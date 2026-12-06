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

const settings = '/api/helpdesk/settings';
const level = (priority: number) => ({
  priority,
  responseMinutes: 15,
  attendMinutes: 60,
  fixMinutes: 240,
  businessHours: true,
});

async function boss(plan: string) {
  const t = await createTestTenant(db, plan);
  const account = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
  const { agent } = await signIn(app, account.email, account.password);
  return { t, agent };
}

describe('rollback of asset classes and request settings', () => {
  it('puts an asset class back, keeps its code, and records a new version and an audit event', async () => {
    const { t, agent } = await boss('professional');
    try {
      const made = (
        await agent
          .post('/api/asset-classes')
          .send({ scheme: 'uniclass', code: 'Ss_70_10', name: 'Boilers', group: 'Heating' })
          .expect(201)
      ).body;
      await agent.patch(`/api/asset-classes/${made.id}`).send({ name: 'Boiler plant', active: false }).expect(200);
      const history = (await agent.get(`/api/config/history/asset_class/${made.id}`).expect(200)).body;
      expect(history.rollbackPath).toBe(`/api/asset-classes/${made.id}/rollback`);
      const back = (await agent.post(history.rollbackPath).send({ version: 1 }).expect(200)).body;
      expect(back).toMatchObject({ code: 'Ss_70_10', name: 'Boilers', active: true });
      const after = (await agent.get(`/api/config/history/asset_class/${made.id}`).expect(200)).body;
      expect(after.versions.map((v: { version: number }) => v.version)).toEqual([3, 2, 1]);
      const audited = await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${t.tenant.id}, true)`;
        return tx.auditEvent.count({ where: { action: 'asset_class.rolled_back', entityId: made.id } });
      });
      expect(audited).toBe(1);
      await agent.post(history.rollbackPath).send({ version: 9 }).expect(404);
      await agent.post(history.rollbackPath).send({ version: 0 }).expect(400);
    } finally {
      await t.cleanup();
    }
  });

  it('puts a request type, a priority rule and a notification template back', async () => {
    const { t, agent } = await boss('professional');
    try {
      const type = (
        await agent
          .post(`${settings}/types`)
          .send({ name: 'Leak', category: 'Plumbing', problemCode: 'Leak', questions: [] })
          .expect(201)
      ).body;
      await agent
        .patch(`${settings}/types/${type.id}`)
        .send({ name: 'Major leak', category: 'Plumbing', problemCode: 'Leak', questions: [], version: type.version })
        .expect(200);
      const history = (await agent.get(`/api/config/history/request_type/${type.id}`).expect(200)).body;
      expect(history.rollbackPath).toBe(`${settings}/rollback/request_type/${type.id}`);
      const back = (await agent.post(history.rollbackPath).send({ version: 1 }).expect(200)).body;
      expect(back.name).toBe('Leak');
      expect(back.version).toBe(3);

      const before = (await agent.get(settings).expect(200)).body.matrix[0];
      await agent
        .put(`${settings}/priority`)
        .send({ impact: before.impact, urgency: before.urgency, ...level(1) })
        .expect(200);
      const rules = await agent.get('/api/config/history?kind=request_priority').expect(200);
      expect(rules.body).toHaveLength(1);
      const rule = rules.body[0];
      await agent
        .put(`${settings}/priority`)
        .send({ impact: before.impact, urgency: before.urgency, ...level(4) })
        .expect(200);
      await agent.post(`${settings}/rollback/request_priority/${rule.entityId}`).send({ version: 1 }).expect(200);
      const now = (await agent.get(settings).expect(200)).body.matrix[0];
      expect(now.priority).toBe(1);

      const note = (title: string) => ({ title, body: 'We have your request.', email: true, push: false });
      await agent.put(`${settings}/notifications/request.received`).send(note('First')).expect(200);
      await agent.put(`${settings}/notifications/request.received`).send(note('Second')).expect(200);
      const templates = (await agent.get('/api/config/history?kind=notification_template').expect(200)).body;
      await agent
        .post(`${settings}/rollback/notification_template/${templates[0].entityId}`)
        .send({ version: 1 })
        .expect(200);
      const shown = (await agent.get(settings).expect(200)).body.templates;
      expect(shown.find((x: { key: string }) => x.key === 'request.received').title).toBe('First');

      await agent.post(`${settings}/rollback/nonsense/${type.id}`).send({ version: 1 }).expect(404);
    } finally {
      await t.cleanup();
    }
  });

  it('refuses a request type version that would clash with an active mailbox', async () => {
    const { t, agent } = await boss('professional');
    try {
      const loc = (await agent.post('/api/locations').send({ code: 'S1', name: 'S1', kind: 'site' }).expect(201)).body;
      const type = (
        await agent
          .post(`${settings}/types`)
          .send({ name: 'Leak', category: 'Plumbing', problemCode: 'Leak', questions: [] })
          .expect(201)
      ).body;
      await agent
        .post(`${settings}/mailboxes`)
        .send({ address: 'leak@example.test', locationId: loc.id, typeId: type.id })
        .expect(201);
      await agent
        .patch(`${settings}/types/${type.id}`)
        .send({ name: 'Leak', category: 'Plumbing', problemCode: 'Leak', questions: [], active: false, version: 1 })
        .expect(409);
    } finally {
      await t.cleanup();
    }
  });

  it('needs the settings permission', async () => {
    const { t, agent } = await boss('professional');
    try {
      const other = await createTestAccount(db, [t.tenant.id], undefined, 'requester');
      const r = await signIn(app, other.email, other.password);
      const id = '00000000-0000-4000-8000-000000000001';
      await r.agent.post(`/api/asset-classes/${id}/rollback`).send({ version: 1 }).expect(403);
      await r.agent.post(`${settings}/rollback/request_type/${id}`).send({ version: 1 }).expect(403);
      expect(agent).toBeDefined();
    } finally {
      await t.cleanup();
    }
  });

  it('cross-tenant: another organisation cannot roll back this organisation’s settings', async () => {
    const a = await boss('professional');
    const b = await boss('professional');
    try {
      const cls = (
        await a.agent
          .post('/api/asset-classes')
          .send({ scheme: 'uniclass', code: 'Ss_70_10', name: 'Boilers', group: 'Heating' })
          .expect(201)
      ).body;
      const type = (
        await a.agent
          .post(`${settings}/types`)
          .send({ name: 'Leak', category: 'Plumbing', problemCode: 'Leak', questions: [] })
          .expect(201)
      ).body;
      await b.agent.post(`/api/asset-classes/${cls.id}/rollback`).send({ version: 1 }).expect(404);
      await b.agent.post(`${settings}/rollback/request_type/${type.id}`).send({ version: 1 }).expect(404);
      const kept = (await a.agent.get('/api/asset-classes').expect(200)).body;
      expect(kept[0].name).toBe('Boilers');
    } finally {
      await a.t.cleanup();
      await b.t.cleanup();
    }
  });
});
