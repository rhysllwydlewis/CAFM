import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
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

const move = (from: string, to: string, label: string, extra: object = {}) => ({
  from,
  to,
  label,
  permissions: [],
  requiredFields: [],
  requireReason: false,
  ...extra,
});
const workflow = {
  entityType: 'work_order',
  name: 'Our jobs',
  states: [
    { key: 'new', label: 'New', category: 'open', initial: true, position: 0 },
    { key: 'checking', label: 'Being checked', category: 'active', position: 1 },
    { key: 'finished', label: 'Finished', category: 'done', position: 2 },
  ],
  transitions: [
    move('new', 'checking', 'Start checking'),
    move('checking', 'finished', 'Finish', { requireReason: true }),
    move('new', 'finished', 'Finish now', { permissions: ['work_orders.edit'] }),
  ],
};

async function tenantWithTech() {
  const t = await createTestTenant(db, 'professional');
  const boss = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
  const tech = await createTestAccount(db, [t.tenant.id], undefined, 'technician');
  const bossAgent = (await signIn(app, boss.email, boss.password)).agent;
  const techAgent = (await signIn(app, tech.email, tech.password)).agent;
  const site = (await bossAgent.post('/api/locations').send({ code: 'MAIN', name: 'Main', kind: 'site' }).expect(201))
    .body;
  await withTenant(db, t.tenant.id, (tx) =>
    tx.membership.updateMany({ where: { id: tech.memberships[0]! }, data: { licence: 'mobile' } }),
  );
  await bossAgent
    .put('/api/locations/access/' + tech.memberships[0])
    .send({ locationIds: [site.id] })
    .expect(200);
  const raise = async (title: string) => {
    const created = (
      await bossAgent
        .post('/api/work-orders')
        .send({
          submissionId: randomUUID(),
          title,
          description: 'Needs a look.',
          locationId: site.id,
          impact: 2,
          urgency: 2,
        })
        .expect(201)
    ).body;
    await bossAgent
      .post(`/api/work-orders/${created.id}/assign`)
      .send({ version: created.version, assigneeId: tech.memberships[0] })
      .expect(201);
    return created.id as string;
  };
  return { ...t, boss: bossAgent, tech: techAgent, raise };
}

it('sends the saved workflow to the phone, applies its moves, and drops finished jobs from the pack', async () => {
  const t = await tenantWithTech();
  try {
    const plain = (await t.tech.get('/api/mobile/work-pack').expect(200)).body;
    expect(plain.workflow).toBeNull();

    await t.boss.put('/api/config/workflows/work_order').send(workflow).expect(200);
    const id = await t.raise('Fix door');
    const pack = (await t.tech.get('/api/mobile/work-pack').expect(200)).body;
    expect(pack.jobs).toHaveLength(1);
    expect(pack.jobs[0].status).toBe('new');
    expect(pack.workflow.labels.checking).toBe('Being checked');
    expect(pack.workflow.categories.finished).toBe('done');
    // The technician sees only the moves their permissions allow: no "Finish now", which needs work_orders.edit.
    const fromNew = pack.workflow.moves
      .filter((m: { from: string }) => m.from === 'new')
      .map((m: { to: string }) => m.to);
    expect(fromNew).toEqual(['checking']);
    expect(pack.workflow.moves).toContainEqual({
      from: 'checking',
      to: 'finished',
      label: 'Finish',
      requireReason: true,
    });
    const changes = (await t.tech.get('/api/mobile/changes?since=' + encodeURIComponent(pack.syncToken)).expect(200))
      .body;
    expect(changes.workflow.labels.new).toBe('New');

    // A queued move is applied through the same workflow check as the website.
    const send = (status: string, version: number, note?: string) =>
      t.tech
        .post('/api/mobile/mutations')
        .send({
          mutations: [
            {
              key: randomUUID(),
              kind: 'status',
              workOrderId: id,
              payload: { version, status, ...(note ? { note } : {}) },
            },
          ],
        })
        .expect(201);
    const version = pack.jobs[0].version as number;
    expect((await send('checking', version)).body.results[0].status).toBe('applied');
    expect((await send('finished', version + 1)).body.results[0]).toMatchObject({ status: 'rejected' });
    expect((await send('finished', version + 1, 'All done')).body.results[0].status).toBe('applied');
    // A move the workflow does not allow is refused.
    expect((await send('new', version + 2)).body.results[0].status).toBe('rejected');

    const after = (await t.tech.get('/api/mobile/work-pack').expect(200)).body;
    expect(after.jobs).toEqual([]);
  } finally {
    await t.cleanup();
  }
});

it('never sends one organisation’s workflow or jobs to another’s technician', async () => {
  const a = await tenantWithTech();
  const b = await tenantWithTech();
  try {
    await a.boss.put('/api/config/workflows/work_order').send(workflow).expect(200);
    await a.raise('Organisation A job');
    const pack = (await b.tech.get('/api/mobile/work-pack').expect(200)).body;
    expect(pack.workflow).toBeNull();
    expect(pack.jobs).toEqual([]);
  } finally {
    await a.cleanup();
    await b.cleanup();
  }
});

it('accepts a sign-off in a state the organisation added when its category is active', async () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const drawing = 'data:image/png;base64,' + png.toString('base64');
  const t = await tenantWithTech();
  try {
    await t.boss.put('/api/config/workflows/work_order').send(workflow).expect(200);
    const id = await t.raise('Sign me');
    const sign = () =>
      t.tech
        .post(`/api/work-orders/${id}/signatures`)
        .send({ role: 'customer', signerName: 'A Customer', image: drawing });
    // "New" is an open state: not yet.
    expect((await sign()).status).toBe(422);
    const pack = (await t.tech.get('/api/mobile/work-pack').expect(200)).body;
    await t.tech
      .post('/api/mobile/mutations')
      .send({
        mutations: [
          {
            key: randomUUID(),
            kind: 'status',
            workOrderId: id,
            payload: { version: pack.jobs[0].version, status: 'checking' },
          },
        ],
      })
      .expect(201);
    expect((await sign()).status).toBe(201);
  } finally {
    await t.cleanup();
  }
});
