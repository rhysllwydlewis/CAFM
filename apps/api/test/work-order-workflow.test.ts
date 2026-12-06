import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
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
    { key: 'dropped', label: 'Dropped', category: 'cancelled', position: 3 },
    { key: 'parts', label: 'Waiting for parts', category: 'paused', position: 4 },
  ],
  transitions: [
    move('new', 'checking', 'Start checking'),
    move('checking', 'finished', 'Finish'),
    move('checking', 'parts', 'Wait for parts'),
    move('parts', 'checking', 'Resume'),
    move('finished', 'checking', 'Reopen'),
    move('new', 'dropped', 'Drop it', { requireReason: true, permissions: ['work_orders.edit'] }),
  ],
};

it('moves jobs through the organisation’s own workflow, and keeps the built-in statuses without one', async () => {
  const t = await createTestTenant(db, 'professional');
  try {
    const boss = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
    const { agent } = await signIn(app, boss.email, boss.password);
    const site = (await agent.post('/api/locations').send({ code: 'MAIN', name: 'Main', kind: 'site' }).expect(201))
      .body;
    const raise = async () =>
      (
        await agent
          .post('/api/work-orders')
          .send({
            submissionId: randomUUID(),
            title: 'Fix door',
            description: 'Door sticks.',
            locationId: site.id,
            impact: 2,
            urgency: 2,
          })
          .expect(201)
      ).body;

    // Without a saved workflow the built-in statuses apply.
    const plain = await raise();
    expect(plain.status).toBe('logged');
    const plainRecord = (await agent.get('/api/work-orders/' + plain.id).expect(200)).body;
    expect(plainRecord.statusLabel).toBe('Logged');
    await agent
      .post(`/api/work-orders/${plain.id}/status`)
      .send({ version: plain.version, status: 'checking' })
      .expect(422);

    await agent.put('/api/config/workflows/work_order').send(workflow).expect(200);
    // A job from before the workflow was saved keeps the built-in moves, so it is never stuck.
    const legacy = (await agent.get('/api/work-orders/' + plain.id).expect(200)).body;
    expect(legacy.moves.length).toBeGreaterThan(0);
    const job = await raise();
    expect(job.status).toBe('new');
    const record = (await agent.get('/api/work-orders/' + job.id).expect(200)).body;
    expect(record.statusLabel).toBe('New');
    expect(record.moves.map((m: { status: string }) => m.status)).toEqual(['checking', 'dropped']);

    // A move the workflow doesn't have is refused, and so is one that needs a reason without it.
    await agent
      .post(`/api/work-orders/${job.id}/status`)
      .send({ version: job.version, status: 'finished' })
      .expect(422);
    await agent.post(`/api/work-orders/${job.id}/status`).send({ version: job.version, status: 'dropped' }).expect(422);
    const started = (
      await agent
        .post(`/api/work-orders/${job.id}/status`)
        .send({ version: job.version, status: 'checking' })
        .expect(201)
    ).body;
    expect(started.status).toBe('checking');
    const detail = (await agent.get('/api/work-orders/' + job.id).expect(200)).body;
    expect(detail.statusLabel).toBe('Being checked');
    expect(detail.attendedAt).not.toBeNull();
    // A paused-category state of the organisation's own takes no pause reason and leaves the SLA clock running.
    const waiting = (
      await agent
        .post(`/api/work-orders/${job.id}/status`)
        .send({ version: started.version, status: 'parts', pauseReason: 'awaiting_parts' })
        .expect(201)
    ).body;
    expect(waiting.status).toBe('parts');
    const resumed = (
      await agent
        .post(`/api/work-orders/${job.id}/status`)
        .send({ version: waiting.version, status: 'checking' })
        .expect(201)
    ).body;
    const done = (
      await agent
        .post(`/api/work-orders/${job.id}/status`)
        .send({ version: resumed.version, status: 'finished' })
        .expect(201)
    ).body;
    expect(done.status).toBe('finished');
    expect(done.completedAt).not.toBeNull();
    // Reopening a finished job clears its completion date.
    const reopened = (
      await agent
        .post(`/api/work-orders/${job.id}/status`)
        .send({ version: done.version, status: 'checking' })
        .expect(201)
    ).body;
    expect(reopened.completedAt).toBeNull();
    const entries = (await agent.get('/api/work-orders/' + job.id).expect(200)).body.entries as { body: string }[];
    expect(entries.map((e) => e.body)).toEqual(
      expect.arrayContaining(['Being checked', 'Waiting for parts', 'Finished']),
    );
  } finally {
    await t.cleanup();
  }
});

it('keeps another organisation’s workflow out of a job', async () => {
  const a = await createTestTenant(db, 'professional');
  const b = await createTestTenant(db, 'professional');
  try {
    const bossA = await createTestAccount(db, [a.tenant.id], undefined, 'super_user');
    const bossB = await createTestAccount(db, [b.tenant.id], undefined, 'super_user');
    const agentA = (await signIn(app, bossA.email, bossA.password)).agent;
    const agentB = (await signIn(app, bossB.email, bossB.password)).agent;
    await agentA.put('/api/config/workflows/work_order').send(workflow).expect(200);
    const site = (await agentB.post('/api/locations').send({ code: 'MAIN', name: 'Main', kind: 'site' }).expect(201))
      .body;
    const job = (
      await agentB
        .post('/api/work-orders')
        .send({
          submissionId: randomUUID(),
          title: 'Fix door',
          description: 'Door sticks.',
          locationId: site.id,
          impact: 2,
          urgency: 2,
        })
        .expect(201)
    ).body;
    // Organisation B has no workflow, so A's states mean nothing there, and A cannot see B's job.
    expect(job.status).toBe('logged');
    await agentB
      .post(`/api/work-orders/${job.id}/status`)
      .send({ version: job.version, status: 'checking' })
      .expect(422);
    await agentA
      .post(`/api/work-orders/${job.id}/status`)
      .send({ version: job.version, status: 'checking' })
      .expect(404);
  } finally {
    await a.cleanup();
    await b.cleanup();
  }
});

it('lists jobs by the organisation’s own statuses: filter, open, unassigned and counts', async () => {
  const t = await createTestTenant(db, 'professional');
  const other = await createTestTenant(db, 'professional');
  try {
    const boss = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
    const { agent } = await signIn(app, boss.email, boss.password);
    const outsider = await createTestAccount(db, [other.tenant.id], undefined, 'super_user');
    const { agent: outsiderAgent } = await signIn(app, outsider.email, outsider.password);
    const site = (await agent.post('/api/locations').send({ code: 'MAIN', name: 'Main', kind: 'site' }).expect(201))
      .body;
    const raise = async () =>
      (
        await agent
          .post('/api/work-orders')
          .send({
            submissionId: randomUUID(),
            title: 'Fix door',
            description: 'Door sticks.',
            locationId: site.id,
            impact: 2,
            urgency: 2,
          })
          .expect(201)
      ).body;

    // Without a saved workflow the list sends no workflow and the built-in statuses filter.
    const before = (await agent.get('/api/work-orders?view=all').expect(200)).body;
    expect(before.workflow).toBeNull();

    await agent.put('/api/config/workflows/work_order').send(workflow).expect(200);
    const kept = await raise();
    const dropped = await raise();
    const checking = await raise();
    await agent
      .post(`/api/work-orders/${checking.id}/status`)
      .send({ version: checking.version, status: 'checking' })
      .expect(201);
    await agent
      .post(`/api/work-orders/${dropped.id}/status`)
      .send({ version: dropped.version, status: 'dropped', note: 'Raised twice' })
      .expect(201);

    const page = (await agent.get('/api/work-orders?view=open').expect(200)).body;
    expect(page.workflow.labels.checking).toBe('Being checked');
    expect(page.workflow.lanes.map((l: { key: string }) => l.key)).toEqual([
      'new',
      'checking',
      'parts',
      'finished',
      'dropped',
    ]);
    // The organisation's cancelled state leaves the open list; the others stay.
    const ids = page.items.map((i: { id: string }) => i.id);
    expect(ids).toContain(kept.id);
    expect(ids).toContain(checking.id);
    expect(ids).not.toContain(dropped.id);
    expect(page.counts.open).toBe(2);
    // Nobody is assigned, so both open jobs are unassigned, whatever their state.
    expect(page.counts.unassigned).toBe(2);
    const unassigned = (await agent.get('/api/work-orders?view=unassigned').expect(200)).body;
    expect(unassigned.items).toHaveLength(2);

    // A state key filters, and a built-in key the workflow lacks matches nothing.
    const filtered = (await agent.get('/api/work-orders?view=all&status=checking').expect(200)).body;
    expect(filtered.items.map((i: { id: string }) => i.id)).toEqual([checking.id]);
    expect((await agent.get('/api/work-orders?view=all&status=on_site').expect(200)).body.items).toHaveLength(0);

    // Another organisation sees none of these jobs or states.
    const theirs = (await outsiderAgent.get('/api/work-orders?view=all&status=checking').expect(200)).body;
    expect(theirs.items).toHaveLength(0);
    expect(theirs.workflow).toBeNull();
  } finally {
    await t.cleanup();
    await other.cleanup();
  }
});

it('changes several jobs at once to the organisation’s own states, and keeps another organisation out', async () => {
  const a = await createTestTenant(db, 'professional');
  const b = await createTestTenant(db, 'professional');
  try {
    const bossA = await createTestAccount(db, [a.tenant.id], undefined, 'super_user');
    const bossB = await createTestAccount(db, [b.tenant.id], undefined, 'super_user');
    const agentA = (await signIn(app, bossA.email, bossA.password)).agent;
    const agentB = (await signIn(app, bossB.email, bossB.password)).agent;
    await agentA.put('/api/config/workflows/work_order').send(workflow).expect(200);
    const site = (await agentA.post('/api/locations').send({ code: 'MAIN', name: 'Main', kind: 'site' }).expect(201))
      .body;
    const raise = async (agent: typeof agentA) => {
      return (
        await agent
          .post('/api/work-orders')
          .send({
            submissionId: randomUUID(),
            title: 'Fix door',
            description: 'Door sticks.',
            locationId: site.id,
            impact: 2,
            urgency: 2,
          })
          .expect(201)
      ).body;
    };
    const one = await raise(agentA);
    const two = await raise(agentA);
    const items = [one, two].map(({ id, version }) => ({ id, version }));
    const result = (
      await agentA.post('/api/work-orders/bulk').send({ action: 'status', status: 'checking', items }).expect(201)
    ).body;
    expect(result.succeeded).toBe(2);
    expect((await agentA.get('/api/work-orders/' + one.id).expect(200)).body.status).toBe('checking');
    // A state the workflow has no move to is reported for each job, not applied.
    const refused = (
      await agentA
        .post('/api/work-orders/bulk')
        .send({
          action: 'status',
          status: 'dropped',
          items: result.results.map(({ id, version }: { id: string; version: number }) => ({ id, version })),
        })
        .expect(201)
    ).body;
    expect(refused.failed).toBe(2);
    // An unknown state key is refused per job, and a malformed one is refused outright.
    await agentA.post('/api/work-orders/bulk').send({ action: 'status', status: 'Not A Key', items }).expect(400);
    // Another organisation cannot change these jobs, whatever state it names.
    const other = (
      await agentB.post('/api/work-orders/bulk').send({ action: 'status', status: 'checking', items }).expect(201)
    ).body;
    expect(other.succeeded).toBe(0);
    expect(other.results.every((row: { status?: number }) => row.status === 404)).toBe(true);
  } finally {
    await a.cleanup();
    await b.cleanup();
  }
});
