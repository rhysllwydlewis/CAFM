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

const field = (key: string, label: string) => ({ entityType: 'asset', key, label, type: 'text', required: false });
const states = [
  { key: 'new', label: 'New', category: 'open', initial: true, position: 0 },
  { key: 'done', label: 'Done', category: 'done', position: 1 },
];
const transitions = [
  { from: 'new', to: 'done', label: 'Finish', permissions: [], requiredFields: [], requireReason: false },
];
const file = (over: Record<string, unknown> = {}) => ({
  format: 'fmstead-config-1',
  fields: [],
  numbering: [],
  workflows: [],
  ...over,
});

async function boss(plan: 'professional' | 'starter' | 'free' = 'professional') {
  const t = await createTestTenant(db, plan);
  const account = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
  const { agent } = await signIn(app, account.email, account.password);
  return { t, agent };
}

describe('configuration import', () => {
  it('previews without writing, then applies, and a second apply changes nothing', async () => {
    const { t, agent } = await boss();
    try {
      const config = file({
        fields: [field('serial_note', 'Serial note')],
        numbering: [{ key: 'work_order', format: 'JOB-{0000}' }],
        workflows: [{ entityType: 'work_order', name: 'Simple', states, transitions }],
      });
      const preview = (await agent.post('/api/config/import/preview').send({ config }).expect(200)).body;
      expect(preview.canApply).toBe(true);
      expect(preview.summary).toMatchObject({ create: 2, update: 1 });
      expect(preview.items.find((i: { kind: string }) => i.kind === 'numbering')).toMatchObject({
        name: 'work_order',
        action: 'update',
        changes: [{ path: 'format', before: 'WO-{00000}', after: 'JOB-{0000}' }],
      });
      expect((await agent.get('/api/config/fields/all').expect(200)).body.fields).toEqual([]);

      const applied = (await agent.post('/api/config/import').send({ config }).expect(200)).body;
      expect(applied.summary).toMatchObject({ create: 2, update: 1 });
      const fields = (await agent.get('/api/config/fields/all').expect(200)).body.fields;
      expect(fields).toEqual([expect.objectContaining({ key: 'serial_note', label: 'Serial note' })]);
      const numbering = (await agent.get('/api/config/numbering').expect(200)).body;
      expect(numbering.find((n: { key: string }) => n.key === 'work_order').format).toBe('JOB-{0000}');
      expect((await agent.get('/api/config/workflows/work_order').expect(200)).body.name).toBe('Simple');
      const history = (await agent.get('/api/config/history').expect(200)).body;
      expect(history.map((h: { kind: string }) => h.kind).sort()).toEqual([
        'field_definition',
        'number_sequence',
        'workflow_definition',
      ]);
      const log = (await agent.get('/api/audit').expect(200)).body as { action: string }[];
      expect(log.map((e) => e.action)).toContain('config.imported');

      const again = (await agent.post('/api/config/import').send({ config }).expect(200)).body;
      expect(again.summary).toMatchObject({ create: 0, update: 0, reactivate: 0, unchanged: 3 });
    } finally {
      await t.cleanup();
    }
  });

  it('moves an export from one organisation into another, and updates and reactivates fields', async () => {
    const from = await boss();
    const to = await boss();
    try {
      await from.agent.post('/api/config/fields').send(field('serial_note', 'Serial note')).expect(201);
      const exported = (await from.agent.get('/api/config/export').expect(200)).body;
      await to.agent.post('/api/config/import').send({ config: exported }).expect(200);
      const copy = (await to.agent.get('/api/config/fields/all').expect(200)).body.fields;
      expect(copy).toEqual([expect.objectContaining({ key: 'serial_note', label: 'Serial note', active: true })]);
      // Change and deactivate it in the target, then import again.
      await to.agent.patch(`/api/config/fields/${copy[0].id}`).send({ label: 'Changed' }).expect(200);
      const preview = (await to.agent.post('/api/config/import/preview').send({ config: exported }).expect(200)).body;
      expect(preview.items[0]).toMatchObject({
        action: 'update',
        changes: [{ path: 'label', before: 'Changed', after: 'Serial note' }],
      });
      await to.agent.delete(`/api/config/fields/${copy[0].id}`).expect(204);
      const react = (await to.agent.post('/api/config/import').send({ config: exported }).expect(200)).body;
      expect(react.items[0].action).toBe('reactivate');
      const after = (await to.agent.get('/api/config/fields/all').expect(200)).body.fields;
      expect(after[0]).toMatchObject({ label: 'Serial note', active: true });
      // The source organisation is untouched.
      expect((await from.agent.get('/api/config/fields/all').expect(200)).body.fields).toHaveLength(1);
    } finally {
      await from.t.cleanup();
      await to.t.cleanup();
    }
  });

  it('refuses a file with problems, and writes none of it', async () => {
    const { t, agent } = await boss();
    try {
      await agent.post('/api/config/fields').send(field('serial_note', 'Serial note')).expect(201);
      const config = file({
        fields: [
          field('new_one', 'New one'),
          { ...field('serial_note', 'Serial note'), type: 'number' },
          { entityType: 'asset', key: 'Bad Key', label: 'x', type: 'text' },
        ],
        numbering: [
          { key: 'nonsense', format: 'X-{0000}' },
          { key: 'asset', format: 'no counter here' },
        ],
      });
      const preview = (await agent.post('/api/config/import/preview').send({ config }).expect(200)).body;
      expect(preview.canApply).toBe(false);
      expect(preview.problems.length).toBe(4);
      const refused = await agent.post('/api/config/import').send({ config }).expect(422);
      expect(refused.body.code).toBe('invalid_import');
      const fields = (await agent.get('/api/config/fields/all').expect(200)).body.fields;
      expect(fields.map((f: { key: string }) => f.key)).toEqual(['serial_note']);
      await agent
        .post('/api/config/import')
        .send({ config: { format: 'other' } })
        .expect(400);
      await agent.post('/api/config/import').send({}).expect(400);
    } finally {
      await t.cleanup();
    }
  });

  it('keeps to the plan: field limit and workflows', async () => {
    const { t, agent } = await boss('free');
    try {
      const many = Array.from({ length: 6 }, (_, i) => field(`f_${i}`, `Field ${i}`));
      const limited = (
        await agent
          .post('/api/config/import/preview')
          .send({ config: file({ fields: many }) })
          .expect(200)
      ).body;
      expect(limited.canApply).toBe(false);
      expect(limited.problems[0]).toMatch(/5 custom fields/);
      const workflows = [{ entityType: 'work_order', name: 'Simple', states, transitions }];
      const noWorkflows = (
        await agent
          .post('/api/config/import/preview')
          .send({ config: file({ workflows }) })
          .expect(200)
      ).body;
      expect(noWorkflows.problems[0]).toMatch(/does not include workflows/);
    } finally {
      await t.cleanup();
    }
  });

  it('needs the settings permission', async () => {
    const t = await createTestTenant(db, 'professional');
    try {
      const requester = await createTestAccount(db, [t.tenant.id], undefined, 'requester');
      const r = await signIn(app, requester.email, requester.password);
      await r.agent.post('/api/config/import/preview').send({ config: file() }).expect(403);
      await r.agent.post('/api/config/import').send({ config: file() }).expect(403);
    } finally {
      await t.cleanup();
    }
  });

  it('cross-tenant: importing into one organisation never touches another', async () => {
    const a = await boss();
    const b = await boss();
    try {
      await b.agent
        .post('/api/config/import')
        .send({ config: file({ fields: [field('only_b', 'Only B')] }) })
        .expect(200);
      expect((await a.agent.get('/api/config/fields/all').expect(200)).body.fields).toEqual([]);
      expect((await a.agent.get('/api/config/history').expect(200)).body).toEqual([]);
    } finally {
      await a.t.cleanup();
      await b.t.cleanup();
    }
  });
});

describe('reference number rollback', () => {
  it('puts an earlier format back as a new version', async () => {
    const { t, agent } = await boss();
    try {
      await agent.put('/api/config/numbering/asset').send({ format: 'EQ-{0000}' }).expect(200);
      await agent.put('/api/config/numbering/asset').send({ format: 'KIT-{0000}' }).expect(200);
      const entry = (await agent.get('/api/config/history?kind=number_sequence').expect(200)).body[0];
      const one = (await agent.get(`/api/config/history/number_sequence/${entry.entityId}`).expect(200)).body;
      expect(one.rollbackPath).toBe(`/api/config/numbering/${entry.entityId}/rollback`);
      await agent.post(one.rollbackPath).send({ version: 1 }).expect(200);
      const numbering = (await agent.get('/api/config/numbering').expect(200)).body;
      expect(numbering.find((n: { key: string }) => n.key === 'asset').format).toBe('EQ-{0000}');
      const after = (await agent.get(`/api/config/history/number_sequence/${entry.entityId}`).expect(200)).body;
      expect(after.versions.map((v: { version: number }) => v.version)).toEqual([3, 2, 1]);
      await agent.post(one.rollbackPath).send({ version: 9 }).expect(404);
      await agent.post(one.rollbackPath).send({ version: 0 }).expect(400);
    } finally {
      await t.cleanup();
    }
  });

  it('is denied to other roles and other organisations', async () => {
    const a = await boss();
    const b = await boss();
    try {
      await a.agent.put('/api/config/numbering/asset').send({ format: 'EQ-{0000}' }).expect(200);
      const entry = (await a.agent.get('/api/config/history?kind=number_sequence').expect(200)).body[0];
      const path = `/api/config/numbering/${entry.entityId}/rollback`;
      await b.agent.post(path).send({ version: 1 }).expect(404);
      const requester = await createTestAccount(db, [a.t.tenant.id], undefined, 'requester');
      const r = await signIn(app, requester.email, requester.password);
      await r.agent.post(path).send({ version: 1 }).expect(403);
    } finally {
      await a.t.cleanup();
      await b.t.cleanup();
    }
  });
});
