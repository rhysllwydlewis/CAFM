import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@fmstead/db';
import { createTestAccount, createTestTenant, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

describe('approvals', () => {
  it('runs a multi-stage, threshold flow with delegation, permissions and audit', async () => {
    const t = await createTestTenant(db, 'professional');
    try {
      const boss = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
      const a = await createTestAccount(db, [t.tenant.id], undefined, 'fm_manager');
      const b = await createTestAccount(db, [t.tenant.id], undefined, 'fm_manager');
      const cover = await createTestAccount(db, [t.tenant.id], undefined, 'fm_manager');
      const outsider = await createTestAccount(db, [t.tenant.id], undefined, 'fm_manager');
      const requester = await createTestAccount(db, [t.tenant.id], undefined, 'requester');
      const [aId, bId, coverId] = [a.memberships[0]!, b.memberships[0]!, cover.memberships[0]!];
      const admin = (await signIn(app, boss.email, boss.password)).agent;

      const flowBody = {
        name: 'Spend',
        stages: [
          { name: 'Manager', mode: 'any', approverIds: [aId] },
          { name: 'Director', mode: 'all', approverIds: [bId, aId], thresholdMinor: 100_000 },
        ],
      };
      // Validation: unknown approver, duplicates, falling thresholds.
      await admin
        .post('/api/approvals/flows')
        .send({ ...flowBody, stages: [{ name: 'X', approverIds: [crypto.randomUUID()] }] })
        .expect(422);
      await admin
        .post('/api/approvals/flows')
        .send({ name: 'Dup', stages: [{ name: 'X', approverIds: [aId, aId] }] })
        .expect(422);
      const flow = (await admin.post('/api/approvals/flows').send(flowBody).expect(201)).body;
      expect((await admin.put(`/api/approvals/flows/${flow.id}`).send(flowBody).expect(200)).body.version).toBe(2);

      // Permissions: only people who may ask can start; requesters cannot manage flows.
      const req = (await signIn(app, requester.email, requester.password)).agent;
      await req.post('/api/approvals/flows').send(flowBody).expect(403);
      await req
        .post('/api/approvals/requests')
        .send({ flowId: flow.id, entityType: 'work_order', entityId: 'w1' })
        .expect(403);

      const mgr = (await signIn(app, a.email, a.password)).agent;
      // Below the threshold: one stage only.
      const small = (
        await mgr
          .post('/api/approvals/requests')
          .send({ flowId: flow.id, entityType: 'work_order', entityId: 'w1', amountMinor: 5_000 })
          .expect(201)
      ).body;
      expect(small.status).toBe('pending');
      await mgr
        .post('/api/approvals/requests')
        .send({ flowId: flow.id, entityType: 'work_order', entityId: 'w1', amountMinor: 5_000 })
        .expect(409);
      const outsiderAgent = (await signIn(app, outsider.email, outsider.password)).agent;
      await outsiderAgent.post(`/api/approvals/requests/${small.id}/decide`).send({ decision: 'approved' }).expect(403);
      const done = (
        await mgr.post(`/api/approvals/requests/${small.id}/decide`).send({ decision: 'approved' }).expect(200)
      ).body;
      expect(done.status).toBe('approved');
      await mgr.post(`/api/approvals/requests/${small.id}/decide`).send({ decision: 'approved' }).expect(409);

      // Above the threshold: two stages, the second needs both approvers; b is covered by a delegate.
      const big = (
        await mgr
          .post('/api/approvals/requests')
          .send({ flowId: flow.id, entityType: 'work_order', entityId: 'w2', amountMinor: 250_000 })
          .expect(201)
      ).body;
      await mgr.post(`/api/approvals/requests/${big.id}/decide`).send({ decision: 'approved' }).expect(200);
      const coverAgent = (await signIn(app, cover.email, cover.password)).agent;
      await coverAgent.post(`/api/approvals/requests/${big.id}/decide`).send({ decision: 'approved' }).expect(403);
      const bAgent = (await signIn(app, b.email, b.password)).agent;
      await bAgent.post('/api/approvals/delegations').send({ toMemberId: coverId }).expect(201);
      expect(
        (await coverAgent.get('/api/approvals/requests?mine=1').expect(200)).body.map((r: { id: string }) => r.id),
      ).toEqual([big.id]);
      await coverAgent.post(`/api/approvals/requests/${big.id}/decide`).send({ decision: 'approved' }).expect(200);
      const after = (
        await mgr.post(`/api/approvals/requests/${big.id}/decide`).send({ decision: 'approved' }).expect(200)
      ).body;
      expect(after.status).toBe('approved');
      expect(after.state.decisions.map((d: { onBehalfOf?: string }) => d.onBehalfOf)).toContain(bId);
      expect(after.amountMinor).toBe(250_000);

      // Rejection ends it, and the flow in use cannot be deleted.
      const rej = (
        await mgr
          .post('/api/approvals/requests')
          .send({ flowId: flow.id, entityType: 'work_order', entityId: 'w3' })
          .expect(201)
      ).body;
      expect(
        (
          await mgr
            .post(`/api/approvals/requests/${rej.id}/decide`)
            .send({ decision: 'rejected', comment: 'No' })
            .expect(200)
        ).body.status,
      ).toBe('rejected');
      await admin.delete(`/api/approvals/flows/${flow.id}`).expect(409);
      // Two requests for one record at once: exactly one starts.
      const racers = await Promise.all(
        [1, 2].map(() =>
          mgr.post('/api/approvals/requests').send({ flowId: flow.id, entityType: 'work_order', entityId: 'w4' }),
        ),
      );
      expect(racers.map((r) => r.status).sort()).toEqual([201, 409]);
      // Delegation checks.
      await bAgent.post('/api/approvals/delegations').send({ toMemberId: bId }).expect(422);
      await bAgent
        .post('/api/approvals/delegations')
        .send({ toMemberId: coverId, startsAt: '2027-02-02T00:00:00Z', endsAt: '2027-01-01T00:00:00Z' })
        .expect(400);

      const audits = (await admin.get('/api/audit?limit=100').expect(200)).body as
        { items?: { action: string }[] } | { action: string }[];
      const actions = (Array.isArray(audits) ? audits : (audits.items ?? [])).map((e) => e.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          'approval_flow.created',
          'approval.requested',
          'approval.approved',
          'approval.rejected',
        ]),
      );
    } finally {
      await t.cleanup();
    }
  });

  it('keeps approvals inside the organisation and behind the workflows feature', async () => {
    const pro = await createTestTenant(db, 'professional');
    const other = await createTestTenant(db, 'professional');
    const starter = await createTestTenant(db, 'starter');
    try {
      const boss = await createTestAccount(db, [pro.tenant.id], undefined, 'super_user');
      const foe = await createTestAccount(db, [other.tenant.id], undefined, 'super_user');
      const small = await createTestAccount(db, [starter.tenant.id], undefined, 'super_user');
      const agent = (await signIn(app, boss.email, boss.password)).agent;
      const flow = (
        await agent
          .post('/api/approvals/flows')
          .send({ name: 'F', stages: [{ name: 'S', approverIds: [boss.memberships[0]] }] })
          .expect(201)
      ).body;
      const request = (
        await agent
          .post('/api/approvals/requests')
          .send({ flowId: flow.id, entityType: 'request', entityId: 'r1' })
          .expect(201)
      ).body;
      const foeAgent = (await signIn(app, foe.email, foe.password)).agent;
      expect((await foeAgent.get('/api/approvals/flows').expect(200)).body).toEqual([]);
      expect((await foeAgent.get('/api/approvals/requests').expect(200)).body).toEqual([]);
      await foeAgent
        .put(`/api/approvals/flows/${flow.id}`)
        .send({ name: 'x', stages: [{ name: 'S', approverIds: [foe.memberships[0]] }] })
        .expect(404);
      await foeAgent.delete(`/api/approvals/flows/${flow.id}`).expect(404);
      await foeAgent.post(`/api/approvals/requests/${request.id}/decide`).send({ decision: 'approved' }).expect(404);
      await foeAgent
        .post('/api/approvals/requests')
        .send({ flowId: flow.id, entityType: 'request', entityId: 'r2' })
        .expect(404);
      await foeAgent.post('/api/approvals/delegations').send({ toMemberId: boss.memberships[0] }).expect(422);
      const smallAgent = (await signIn(app, small.email, small.password)).agent;
      await smallAgent.get('/api/approvals/flows').expect(403);
      await smallAgent.get('/api/approvals/requests').expect(403);
      await smallAgent.post(`/api/approvals/requests/${request.id}/decide`).send({ decision: 'approved' }).expect(403);
    } finally {
      await pro.cleanup();
      await other.cleanup();
      await starter.cleanup();
    }
  });
});
