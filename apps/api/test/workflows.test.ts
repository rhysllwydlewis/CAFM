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

const move = (from: string, to: string, label: string) => ({
  from,
  to,
  label,
  permissions: [],
  requiredFields: [],
  requireReason: false,
});
const workflow = (name: string, extra: object[] = []) => ({
  entityType: 'work_order',
  name,
  states: [
    { key: 'new', label: 'New', category: 'open', initial: true, position: 0 },
    { key: 'doing', label: 'In progress', category: 'active', position: 1 },
    { key: 'done', label: 'Done', category: 'done', position: 2 },
    ...extra,
  ],
  transitions: [move('new', 'doing', 'Start'), move('doing', 'done', 'Finish')],
});

describe('workflow definitions', () => {
  it('saves a workflow as versions that can be rolled back, and audits each change', async () => {
    const t = await createTestTenant(db, 'professional');
    try {
      const boss = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
      const { agent } = await signIn(app, boss.email, boss.password);
      await agent.get('/api/config/workflows/work_order').expect(404);
      const first = (await agent.put('/api/config/workflows/work_order').send(workflow('Standard')).expect(200)).body;
      expect(first.version).toBe(1);
      const second = (await agent.put('/api/config/workflows/work_order').send(workflow('Renamed')).expect(200)).body;
      expect(second.version).toBe(2);
      const versions = (await agent.get('/api/config/workflows/work_order/versions').expect(200)).body;
      expect(versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
      const rolled = (await agent.post('/api/config/workflows/work_order/rollback').send({ version: 1 }).expect(200))
        .body;
      expect(rolled.name).toBe('Standard');
      expect(rolled.version).toBe(3);
      expect(rolled.states.map((s: { key: string }) => s.key)).toEqual(['new', 'doing', 'done']);
      const log = (await agent.get('/api/audit').expect(200)).body as { action: string }[];
      expect(log.map((e) => e.action)).toEqual(expect.arrayContaining(['workflow.saved', 'workflow.rolled_back']));
      await agent.post('/api/config/workflows/work_order/rollback').send({ version: 99 }).expect(404);
    } finally {
      await t.cleanup();
    }
  });

  it('refuses a workflow that cannot run, with the reasons', async () => {
    const t = await createTestTenant(db, 'professional');
    try {
      const boss = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
      const { agent } = await signIn(app, boss.email, boss.password);
      const orphan = { key: 'stuck', label: 'Stuck', category: 'paused', position: 3 };
      const res = await agent
        .put('/api/config/workflows/work_order')
        .send(workflow('Bad', [orphan]))
        .expect(422);
      expect(res.body.problems).toContain('The state "Stuck" cannot be reached.');
      const base = workflow('Unknown permission');
      const unknown = {
        ...base,
        transitions: [{ ...base.transitions[0]!, permissions: ['made.up'] }, ...base.transitions.slice(1)],
      };
      const bad = await agent.put('/api/config/workflows/work_order').send(unknown).expect(422);
      expect(bad.body.problems).toContain('The move "Start" needs "made.up", which is not a permission.');
      await agent.put('/api/config/workflows/request').send(workflow('Mismatch')).expect(422);
      await agent.get('/api/config/workflows/spaceship').expect(400);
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
      await r.agent.get('/api/config/workflows').expect(403);
      await r.agent.put('/api/config/workflows/work_order').send(workflow('x')).expect(403);
      const boss = await createTestAccount(db, [starter.tenant.id], undefined, 'super_user');
      const b = await signIn(app, boss.email, boss.password);
      await b.agent.get('/api/config/workflows').expect(403);
    } finally {
      await pro.cleanup();
      await starter.cleanup();
    }
  });

  it('cross-tenant: another organisation’s workflow is invisible and can’t be rolled back', async () => {
    const a = await createTestTenant(db, 'professional');
    const b = await createTestTenant(db, 'professional');
    try {
      const bossA = await createTestAccount(db, [a.tenant.id], undefined, 'super_user');
      const bossB = await createTestAccount(db, [b.tenant.id], undefined, 'super_user');
      const sa = await signIn(app, bossA.email, bossA.password);
      const sb = await signIn(app, bossB.email, bossB.password);
      await sa.agent.put('/api/config/workflows/work_order').send(workflow('Mine')).expect(200);
      await sb.agent.get('/api/config/workflows/work_order').expect(404);
      expect((await sb.agent.get('/api/config/workflows').expect(200)).body).toEqual([]);
      await sb.agent.get('/api/config/workflows/work_order/versions').expect(404);
      await sb.agent.post('/api/config/workflows/work_order/rollback').send({ version: 1 }).expect(404);
      // B saving its own does not touch A's.
      await sb.agent.put('/api/config/workflows/work_order').send(workflow('Theirs')).expect(200);
      expect((await sa.agent.get('/api/config/workflows/work_order').expect(200)).body.name).toBe('Mine');
    } finally {
      await a.cleanup();
      await b.cleanup();
    }
  });
});
