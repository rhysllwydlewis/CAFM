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

const rule = (name: string, extra: object = {}) => ({
  name,
  entityType: 'work_order',
  trigger: 'created',
  conditions: [{ field: 'priority', operator: 'less_than', value: 3 }],
  actions: [{ type: 'add_note', text: 'Urgent job logged' }],
  ...extra,
});

describe('automation rules', () => {
  it('creates a rule switched off, saves versions, rolls back and audits', async () => {
    const t = await createTestTenant(db, 'professional');
    try {
      const boss = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
      const { agent } = await signIn(app, boss.email, boss.password);
      const made = (await agent.post('/api/config/automation').send(rule('Urgent')).expect(201)).body;
      expect(made.enabled).toBe(false);
      const forced = (
        await agent
          .post('/api/config/automation')
          .send(rule('Eager', { enabled: true }))
          .expect(201)
      ).body;
      expect(forced.enabled).toBe(false);
      expect(made.version).toBe(1);
      const saved = (
        await agent
          .put(`/api/config/automation/${made.id}`)
          .send(rule('Urgent v2', { enabled: true }))
          .expect(200)
      ).body;
      expect(saved).toMatchObject({ name: 'Urgent v2', enabled: true, version: 2 });
      const versions = (await agent.get(`/api/config/automation/${made.id}/versions`).expect(200)).body;
      expect(versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
      const back = (await agent.post(`/api/config/automation/${made.id}/rollback`).send({ version: 1 }).expect(200))
        .body;
      expect(back).toMatchObject({ name: 'Urgent', enabled: false, version: 3 });
      await agent.post(`/api/config/automation/${made.id}/rollback`).send({ version: 99 }).expect(404);
      expect((await agent.get('/api/config/automation?entityType=request').expect(200)).body).toEqual([]);
      expect((await agent.get('/api/config/automation?entityType=work_order').expect(200)).body).toHaveLength(2);
      const history = (await agent.get('/api/config/history').expect(200)).body as
        { kind: string }[] | { items: { kind: string }[] };
      const items = Array.isArray(history) ? history : history.items;
      expect(items.some((h) => h.kind === 'automation_rule')).toBe(true);
      await agent.delete(`/api/config/automation/${made.id}`).expect(204);
      await agent.get(`/api/config/automation/${made.id}`).expect(404);
      const log = (await agent.get('/api/audit').expect(200)).body as { action: string }[];
      expect(log.map((e) => e.action)).toEqual(
        expect.arrayContaining([
          'automation.created',
          'automation.saved',
          'automation.rolled_back',
          'automation.deleted',
        ]),
      );
    } finally {
      await t.cleanup();
    }
  });

  it('refuses a rule that cannot run, with the reasons', async () => {
    const t = await createTestTenant(db, 'professional');
    try {
      const boss = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
      const { agent } = await signIn(app, boss.email, boss.password);
      const bad = await agent
        .post('/api/config/automation')
        .send(
          rule('Bad', {
            actions: [{ type: 'set_field', field: 'status', value: 'closed' }],
            conditions: [{ field: 'priority', operator: 'in', value: 2 }],
          }),
        )
        .expect(422);
      expect(bad.body.problems).toHaveLength(2);
      await agent
        .post('/api/config/automation')
        .send(rule('No actions', { actions: [] }))
        .expect(400);
      await agent
        .post('/api/config/automation')
        .send(rule('Odd', { trigger: 'whenever' }))
        .expect(400);
    } finally {
      await t.cleanup();
    }
  });

  it('test runs say what would happen, change nothing and land in the run history', async () => {
    const t = await createTestTenant(db, 'professional');
    try {
      const boss = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
      const { agent } = await signIn(app, boss.email, boss.password);
      const made = (await agent.post('/api/config/automation').send(rule('Urgent')).expect(201)).body;
      const hit = (
        await agent
          .post(`/api/config/automation/${made.id}/test`)
          .send({ record: { priority: 1 } })
          .expect(200)
      ).body;
      expect(hit.outcome).toBe('matched');
      expect(hit.actions).toHaveLength(1);
      const miss = (
        await agent
          .post(`/api/config/automation/${made.id}/test`)
          .send({ record: { priority: 4 } })
          .expect(200)
      ).body;
      expect(miss.outcome).toBe('no_match');
      expect(miss.conditions).toEqual([{ field: 'priority', operator: 'less_than', held: false }]);
      const loop = (
        await agent
          .post(`/api/config/automation/${made.id}/test`)
          .send({ record: { priority: 1 }, chain: [made.id] })
          .expect(200)
      ).body;
      expect(loop.outcome).toBe('loop_blocked');
      const runs = (await agent.get(`/api/config/automation/${made.id}/runs`).expect(200)).body as {
        mode: string;
        outcome: string;
      }[];
      expect(runs).toHaveLength(3);
      expect(runs.every((r) => r.mode === 'test')).toBe(true);
      expect(runs.map((r) => r.outcome).sort()).toEqual(['loop_blocked', 'matched', 'no_match']);
    } finally {
      await t.cleanup();
    }
  });

  it('needs the settings permission and the workflows feature', async () => {
    const pro = await createTestTenant(db, 'professional');
    const starter = await createTestTenant(db, 'starter');
    try {
      const requester = await createTestAccount(db, [pro.tenant.id], undefined, 'requester');
      const r = await signIn(app, requester.email, requester.password);
      await r.agent.get('/api/config/automation').expect(403);
      await r.agent.post('/api/config/automation').send(rule('x')).expect(403);
      const boss = await createTestAccount(db, [starter.tenant.id], undefined, 'super_user');
      const b = await signIn(app, boss.email, boss.password);
      await b.agent.get('/api/config/automation').expect(403);
      await b.agent.post('/api/config/automation').send(rule('x')).expect(403);
    } finally {
      await pro.cleanup();
      await starter.cleanup();
    }
  });

  it('cross-tenant: another organisation’s rules are invisible and untouchable', async () => {
    const a = await createTestTenant(db, 'professional');
    const b = await createTestTenant(db, 'professional');
    try {
      const bossA = await createTestAccount(db, [a.tenant.id], undefined, 'super_user');
      const bossB = await createTestAccount(db, [b.tenant.id], undefined, 'super_user');
      const sa = await signIn(app, bossA.email, bossA.password);
      const sb = await signIn(app, bossB.email, bossB.password);
      const mine = (await sa.agent.post('/api/config/automation').send(rule('Mine')).expect(201)).body;
      const url = `/api/config/automation/${mine.id}`;
      expect((await sb.agent.get('/api/config/automation').expect(200)).body).toEqual([]);
      await sb.agent.get(url).expect(404);
      await sb.agent.put(url).send(rule('Hijack')).expect(404);
      await sb.agent.delete(url).expect(404);
      await sb.agent.get(`${url}/versions`).expect(404);
      await sb.agent.get(`${url}/runs`).expect(404);
      await sb.agent.post(`${url}/test`).send({ record: {} }).expect(404);
      await sb.agent.post(`${url}/rollback`).send({ version: 1 }).expect(404);
      expect((await sa.agent.get(url).expect(200)).body.name).toBe('Mine');
    } finally {
      await a.cleanup();
      await b.cleanup();
    }
  });
});
