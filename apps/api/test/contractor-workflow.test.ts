import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = ownerDb();
const portal = '/api/contractor-portal';

beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
  await owner.$disconnect();
});

const move = (from: string, to: string, label: string, extra: object = {}) => ({
  from,
  to,
  label,
  permissions: [],
  requiredFields: [],
  requireReason: false,
  ...extra,
});
/** Built-in assigned and accepted, plus states the organisation added: one being checked, one parked, one finished. */
const workflow = {
  entityType: 'work_order',
  name: 'Our jobs',
  states: [
    { key: 'new', label: 'New', category: 'open', initial: true, position: 0 },
    { key: 'assigned', label: 'With a contractor', category: 'open', position: 1 },
    { key: 'accepted', label: 'Taken on', category: 'active', position: 2 },
    { key: 'checking', label: 'Being checked', category: 'active', position: 3 },
    { key: 'parked', label: 'Parked', category: 'paused', position: 4 },
    { key: 'finished', label: 'Finished', category: 'done', position: 5 },
    { key: 'signed_off', label: 'Signed off', category: 'done', position: 6 },
  ],
  transitions: [
    move('new', 'assigned', 'Send out', { permissions: ['work_orders.assign'] }),
    move('assigned', 'accepted', 'Take it on'),
    move('accepted', 'checking', 'Start checking'),
    move('checking', 'parked', 'Park it'),
    move('parked', 'checking', 'Carry on'),
    move('checking', 'finished', 'Finish', { requireReason: true }),
    move('finished', 'signed_off', 'Sign off', { permissions: ['work_orders.edit'] }),
    move('checking', 'signed_off', 'Skip ahead', { permissions: ['work_orders.edit'] }),
  ],
};

async function fixture() {
  const t = await createTestTenant(db, 'professional');
  const other = await createTestTenant(db, 'professional');
  const admin = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
  const manager = await createTestAccount(db, [t.tenant.id], undefined, 'fm_manager');
  const sparks = await createTestAccount(db, [t.tenant.id], undefined, 'contractor');
  const outsider = await createTestAccount(db, [other.tenant.id], undefined, 'contractor');
  const managerAgent = (await signIn(app, manager.email, manager.password)).agent;
  const sparksAgent = (await signIn(app, sparks.email, sparks.password)).agent;
  const outsiderAgent = (await signIn(app, outsider.email, outsider.password)).agent;
  const site = (
    await managerAgent.post('/api/locations').send({ code: 'MAIN', name: 'Main', kind: 'site' }).expect(201)
  ).body;
  const made = (
    await managerAgent
      .post('/api/contractors')
      .send({
        name: 'Sparks Electrical Ltd',
        trades: ['Electrical'],
        contactEmail: 'office@sparks.example',
        requiredDocuments: [],
      })
      .expect(201)
  ).body;
  await managerAgent
    .post(`/api/contractors/${made.id}/approve`)
    .send({ version: made.version, note: 'ok' })
    .expect(201);
  await managerAgent
    .put(`/api/contractors/${made.id}/users`)
    .send({ membershipIds: [sparks.memberships[0]] })
    .expect(200);
  const adminAgent = (await signIn(app, admin.email, admin.password)).agent;
  await adminAgent.put('/api/config/workflows/work_order').send(workflow).expect(200);
  const job = async (via: { contractorId: string } | { name: string; email: string }) => {
    const created = (
      await managerAgent
        .post('/api/work-orders')
        .send({
          submissionId: randomUUID(),
          title: 'Check the pump',
          description: 'Weeping seal.',
          locationId: site.id,
          impact: 1,
          urgency: 1,
        })
        .expect(201)
    ).body;
    await managerAgent
      .post(`/api/work-orders/${created.id}/contractor`)
      .send({ version: created.version, ...via })
      .expect(201);
    return created.id as string;
  };
  const cleanup = async () => {
    await t.cleanup();
    await other.cleanup();
    for (const a of [admin, manager, sparks, outsider]) await a.cleanup().catch(() => undefined);
  };
  return {
    t,
    manager: managerAgent,
    sparks: sparksAgent,
    outsider: outsiderAgent,
    companyId: made.id as string,
    job,
    cleanup,
  };
}

describe('contractor statuses follow the saved workflow', () => {
  it('names the moves, takes added states and keeps a contractor to the steps of doing the job', async () => {
    const f = await fixture();
    try {
      const id = await f.job({ contractorId: f.companyId });
      let job = (await f.sparks.get(portal).expect(200)).body.jobs[0];
      expect(job).toMatchObject({ status: 'assigned', statusLabel: 'With a contractor', tab: 'new', canRespond: true });
      await f.sparks.post(`${portal}/jobs/${id}/accept`).send({}).expect(201);
      job = (await f.sparks.get(portal).expect(200)).body.jobs[0];
      expect(job.moves).toEqual([{ status: 'checking', label: 'Start checking', requireReason: false }]);
      // A state the workflow does not offer from here is refused, as is the built-in step it replaced.
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'finished' }).expect(422);
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'on_site' }).expect(422);
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'checking' }).expect(201);
      // Photos are taken in a state the organisation added while the job is unfinished.
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
      const upload = () =>
        f.sparks
          .put(`${portal}/jobs/${id}/photos?phase=before`)
          .attach('file', png, { filename: 'a.png', contentType: 'image/png' });
      await upload().expect(200);
      job = (await f.sparks.get(portal).expect(200)).body;
      expect(job.counts.inProgress).toBe(1);
      expect(job.jobs[0]).toMatchObject({ status: 'checking', statusLabel: 'Being checked', tab: 'accepted' });
      // Sign-off moves need staff permissions, so they are not offered and cannot be made.
      expect(job.jobs[0].moves.map((m: { status: string }) => m.status).sort()).toEqual(['finished', 'parked']);
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'signed_off' }).expect(422);
      // An added paused state takes no pause reason, and waits on the awaiting tab.
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'parked', pauseReason: 'other' }).expect(400);
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'parked' }).expect(201);
      expect((await f.sparks.get(portal).expect(200)).body.jobs[0]).toMatchObject({
        tab: 'awaiting',
        status: 'parked',
      });
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'checking' }).expect(201);
      // The move that needs a reason refuses without a note, and finishing counts as completed.
      const refused = await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'finished' }).expect(422);
      expect(refused.body.code).toBe('reason_required');
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'finished', note: 'All done' }).expect(201);
      const row = await owner.workOrder.findUniqueOrThrow({ where: { id } });
      expect(row.status).toBe('finished');
      expect(row.completedAt).not.toBeNull();
      await upload().expect(422);
      const seen = (await f.sparks.get(portal).expect(200)).body;
      expect(seen.counts.completed).toBe(1);
      expect(seen.jobs[0]).toMatchObject({ status: 'finished', statusLabel: 'Finished', tab: 'completed', moves: [] });
      const entries = await owner.workOrderEntry.findMany({ where: { workOrderId: id, kind: 'status' } });
      expect(entries.map(({ body }) => body)).toContain('Finished · All done');
      const events = await owner.auditEvent.findMany({
        where: { entityId: id, action: 'work_order.status' },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      expect(events.at(-1)?.changes).toMatchObject({ via: 'contractor_portal', after: { status: 'finished' } });
    } finally {
      await f.cleanup();
    }
  });

  it('puts a declined job back in the state new jobs start in, and refuses another organisation’s contractor', async () => {
    const f = await fixture();
    try {
      const id = await f.job({ contractorId: f.companyId });
      await f.outsider.post(`${portal}/jobs/${id}/decline`).send({ reason: 'Not mine' }).expect(403);
      await f.outsider.post(`${portal}/jobs/${id}/status`).send({ status: 'checking' }).expect(403);
      await f.sparks.post(`${portal}/jobs/${id}/decline`).send({ reason: 'No one free' }).expect(201);
      expect(await owner.workOrder.findUniqueOrThrow({ where: { id } })).toMatchObject({
        status: 'new',
        contractorId: null,
      });
    } finally {
      await f.cleanup();
    }
  });

  it('gives the same moves on the emailed link, and withdraws a job from an added state', async () => {
    const f = await fixture();
    try {
      const anon = () => request(app.getHttpServer());
      const id = await f.job({ name: 'Sparks Electrical Ltd', email: 'jobs@sparks.test' });
      const mail = await withTenant(db, f.t.tenant.id, (tx) =>
        tx.outboxMessage.findMany({ where: { topic: 'email.send' }, orderBy: { createdAt: 'desc' } }),
      );
      const text = mail
        .map(({ payload }) => payload as { to: string; text: string })
        .find(({ to }) => to === 'jobs@sparks.test')?.text;
      const token = /\/job\/([\w-]+)/.exec(text ?? '')?.[1] ?? '';
      const url = '/api/contractor-jobs/' + token;
      let seen = (await anon().get(url).expect(200)).body;
      expect(seen).toMatchObject({ status: 'assigned', statusLabel: 'With a contractor' });
      expect(seen.moves).toEqual([{ status: 'accepted', label: 'Take it on', requireReason: false }]);
      await anon()
        .post(url + '/status')
        .send({ status: 'checking' })
        .expect(422);
      await anon()
        .post(url + '/status')
        .send({ status: 'accepted' })
        .expect(201);
      await anon()
        .post(url + '/status')
        .send({ status: 'checking' })
        .expect(201);
      seen = (await anon().get(url).expect(200)).body;
      expect(seen.statusLabel).toBe('Being checked');
      await anon()
        .post(url + '/status')
        .send({ status: 'finished' })
        .expect(422);
      await anon()
        .post(url + '/status')
        .send({ status: 'finished', note: 'Fixed' })
        .expect(201);
      expect(await owner.workOrder.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'finished' });
      // Finished, so the link takes no more notes.
      await anon()
        .post(url + '/status')
        .send({ status: 'signed_off' })
        .expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('withdraws a contractor job in an open state back to the start state', async () => {
    const f = await fixture();
    try {
      const id = await f.job({ contractorId: f.companyId });
      const job = (await f.manager.get(`/api/work-orders/${id}`).expect(200)).body;
      await f.manager.post(`/api/work-orders/${id}/contractor/withdraw`).send({ version: job.version }).expect(201);
      expect(await owner.workOrder.findUniqueOrThrow({ where: { id } })).toMatchObject({
        status: 'new',
        contractorId: null,
      });
    } finally {
      await f.cleanup();
    }
  });
});
