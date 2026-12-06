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

const field = (label: string) => ({ entityType: 'asset', key: 'serial_note', label, type: 'text', required: false });

describe('configuration history', () => {
  it('lists versions with who changed what, and points to the rollback', async () => {
    const t = await createTestTenant(db, 'professional');
    try {
      const boss = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
      const { agent } = await signIn(app, boss.email, boss.password);
      const created = (await agent.post('/api/config/fields').send(field('Serial note')).expect(201)).body;
      await agent.patch(`/api/config/fields/${created.id}`).send({ label: 'Serial notes' }).expect(200);
      const all = (await agent.get('/api/config/history').expect(200)).body;
      expect(all[0]).toMatchObject({
        kind: 'field_definition',
        kindLabel: 'Custom field',
        version: 2,
        name: 'Serial notes',
      });
      expect(all[0].createdBy).toBe('Test Person');
      await agent.get('/api/config/history?kind=workflow_definition').expect(200).expect([]);
      const one = (await agent.get(`/api/config/history/field_definition/${created.id}`).expect(200)).body;
      expect(one.rollbackPath).toBe(`/api/config/fields/${created.id}/rollback`);
      expect(one.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
      expect(one.versions[0].current).toBe(true);
      expect(one.versions[0].changes).toEqual([{ path: 'label', before: 'Serial note', after: 'Serial notes' }]);
      await agent.get('/api/config/history?kind=nonsense').expect(400);
      await agent.get('/api/config/history/field_definition/not-a-uuid').expect(400);
    } finally {
      await t.cleanup();
    }
  });

  it('points a workflow at its own rollback', async () => {
    const t = await createTestTenant(db, 'professional');
    try {
      const boss = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
      const { agent } = await signIn(app, boss.email, boss.password);
      const move = {
        from: 'new',
        to: 'done',
        label: 'Finish',
        permissions: [],
        requiredFields: [],
        requireReason: false,
      };
      const states = [
        { key: 'new', label: 'New', category: 'open', initial: true, position: 0 },
        { key: 'done', label: 'Done', category: 'done', position: 1 },
      ];
      const saved = (
        await agent
          .put('/api/config/workflows/work_order')
          .send({ entityType: 'work_order', name: 'Simple', states, transitions: [move] })
          .expect(200)
      ).body;
      const one = (await agent.get(`/api/config/history/workflow_definition/${saved.id}`).expect(200)).body;
      expect(one.rollbackPath).toBe('/api/config/workflows/work_order/rollback');
    } finally {
      await t.cleanup();
    }
  });

  it('hides mailbox history outside a site-restricted administrator’s locations', async () => {
    const t = await createTestTenant(db, 'professional');
    try {
      const boss = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
      const { agent } = await signIn(app, boss.email, boss.password);
      const site = async (code: string) =>
        (await agent.post('/api/locations').send({ code, name: code, kind: 'site' }).expect(201)).body;
      const [mine, theirs] = [await site('MINE'), await site('THEIRS')];
      const type = (
        await agent
          .post('/api/helpdesk/settings/types')
          .send({ name: 'Leak', category: 'Plumbing', problemCode: 'Leak', questions: [] })
          .expect(201)
      ).body;
      const mailbox = async (address: string, locationId: string) =>
        (
          await agent
            .post('/api/helpdesk/settings/mailboxes')
            .send({ address, locationId, typeId: type.id })
            .expect(201)
        ).body;
      const own = await mailbox('mine@example.test', mine.id);
      const other = await mailbox('theirs@example.test', theirs.id);
      const admin = await createTestAccount(db, [t.tenant.id], undefined, 'administrator');
      const restricted = (await signIn(app, admin.email, admin.password)).agent;
      await agent
        .put(`/api/locations/access/${admin.memberships[0]}`)
        .send({ locationIds: [mine.id] })
        .expect(200);
      const seen = (await restricted.get('/api/config/history?kind=request_mailbox').expect(200)).body;
      expect(seen.map((v: { entityId: string }) => v.entityId)).toEqual([own.id]);
      await restricted.get(`/api/config/history/request_mailbox/${own.id}`).expect(200);
      await restricted.get(`/api/config/history/request_mailbox/${other.id}`).expect(404);
    } finally {
      await t.cleanup();
    }
  });

  it('needs the settings permission', async () => {
    const t = await createTestTenant(db, 'professional');
    try {
      const requester = await createTestAccount(db, [t.tenant.id], undefined, 'requester');
      const r = await signIn(app, requester.email, requester.password);
      await r.agent.get('/api/config/history').expect(403);
    } finally {
      await t.cleanup();
    }
  });

  it('cross-tenant: another organisation’s history is invisible', async () => {
    const a = await createTestTenant(db, 'professional');
    const b = await createTestTenant(db, 'professional');
    try {
      const bossA = await createTestAccount(db, [a.tenant.id], undefined, 'super_user');
      const bossB = await createTestAccount(db, [b.tenant.id], undefined, 'super_user');
      const sa = await signIn(app, bossA.email, bossA.password);
      const sb = await signIn(app, bossB.email, bossB.password);
      const created = (await sa.agent.post('/api/config/fields').send(field('Mine')).expect(201)).body;
      expect((await sb.agent.get('/api/config/history').expect(200)).body).toEqual([]);
      await sb.agent.get(`/api/config/history/field_definition/${created.id}`).expect(404);
    } finally {
      await a.cleanup();
      await b.cleanup();
    }
  });
});

describe('configuration export', () => {
  it('exports settings as JSON, audits it, and leaves workflows out of a plan without them', async () => {
    const pro = await createTestTenant(db, 'professional');
    const starter = await createTestTenant(db, 'starter');
    try {
      const boss = await createTestAccount(db, [pro.tenant.id], undefined, 'super_user');
      const { agent } = await signIn(app, boss.email, boss.password);
      await agent.post('/api/config/fields').send(field('Serial note')).expect(201);
      const file = (await agent.get('/api/config/export').expect(200)).body;
      expect(file.format).toBe('fmstead-config-1');
      expect(file.fields).toEqual([
        expect.objectContaining({ entityType: 'asset', key: 'serial_note', label: 'Serial note' }),
      ]);
      expect(file.numbering.length).toBeGreaterThan(0);
      expect(file.workflows).toEqual([]);
      const log = (await agent.get('/api/audit').expect(200)).body as { action: string }[];
      expect(log.map((e) => e.action)).toContain('config.exported');
      const other = await createTestAccount(db, [starter.tenant.id], undefined, 'super_user');
      const o = await signIn(app, other.email, other.password);
      const theirs = (await o.agent.get('/api/config/export').expect(200)).body;
      expect(theirs.fields).toEqual([]);
      const requester = await createTestAccount(db, [pro.tenant.id], undefined, 'requester');
      const r = await signIn(app, requester.email, requester.password);
      await r.agent.get('/api/config/export').expect(403);
    } finally {
      await pro.cleanup();
      await starter.cleanup();
    }
  });
});
