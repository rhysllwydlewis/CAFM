import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@fmstead/db';
import { createTestAccount, createTestTenant, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const helpdesk = '/api/helpdesk';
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
  entityType: 'request',
  name: 'Our requests',
  states: [
    { key: 'received', label: 'Received', category: 'open', initial: true, position: 0 },
    { key: 'looking', label: 'Looking into it', category: 'active', position: 1 },
    { key: 'fixed', label: 'Fixed', category: 'done', position: 2 },
    { key: 'declined', label: 'Declined', category: 'cancelled', position: 3 },
  ],
  transitions: [
    move('received', 'looking', 'Start looking'),
    move('looking', 'fixed', 'Mark fixed'),
    move('fixed', 'looking', 'Reopen'),
    move('received', 'declined', 'Decline', { requireReason: true }),
  ],
};

async function setup(plan = 'professional') {
  const t = await createTestTenant(db, plan);
  const boss = await createTestAccount(db, [t.tenant.id], undefined, 'super_user');
  const agent = (await signIn(app, boss.email, boss.password)).agent;
  const site = (await agent.post('/api/locations').send({ code: 'MAIN', name: 'Main', kind: 'site' }).expect(201)).body;
  const type = (
    await agent
      .post(helpdesk + '/settings/types')
      .send({ name: 'Leak', category: 'Plumbing', problemCode: 'Leak' })
      .expect(201)
  ).body;
  const raise = async () =>
    (
      await agent
        .post(helpdesk + '/requests')
        .send({
          submissionId: randomUUID(),
          title: 'Leak',
          description: 'Water on the floor.',
          locationId: site.id,
          typeId: type.id,
          answers: {},
        })
        .expect(201)
    ).body;
  return { t, agent, raise };
}

it('moves requests through the organisation’s own workflow, and keeps the built-in statuses without one', async () => {
  const { t, agent, raise } = await setup();
  try {
    const plain = await raise();
    expect(plain.status).toBe('new');
    await agent
      .patch(helpdesk + '/requests/' + plain.id)
      .send({ version: plain.version, status: 'looking' })
      .expect(422);

    await agent.put('/api/config/workflows/request').send(workflow).expect(200);
    // A request from before the workflow was saved keeps the built-in moves, so it is never stuck.
    const legacy = (await agent.get(helpdesk + '/requests/' + plain.id).expect(200)).body;
    expect(legacy.moves.map((m: { status: string }) => m.status)).toContain('in_progress');

    const fresh = await raise();
    expect(fresh.status).toBe('received');
    const detail = (await agent.get(helpdesk + '/requests/' + fresh.id).expect(200)).body;
    expect(detail.statusLabel).toBe('Received');
    expect(detail.moves.map((m: { status: string }) => m.status).sort()).toEqual(['declined', 'looking']);

    // A move the workflow does not have is refused, a move that needs a reason takes a note.
    await agent
      .patch(helpdesk + '/requests/' + fresh.id)
      .send({ version: fresh.version, status: 'fixed' })
      .expect(422);
    await agent
      .patch(helpdesk + '/requests/' + fresh.id)
      .send({ version: fresh.version, status: 'declined' })
      .expect(422);
    const looking = (
      await agent
        .patch(helpdesk + '/requests/' + fresh.id)
        .send({ version: fresh.version, status: 'looking' })
        .expect(200)
    ).body;
    expect(looking.status).toBe('looking');
    const fixed = (
      await agent
        .patch(helpdesk + '/requests/' + fresh.id)
        .send({ version: looking.version, status: 'fixed' })
        .expect(200)
    ).body;
    expect(fixed.status).toBe('fixed');

    // A state in the done category is finished: it leaves the open queue and takes no new assignee.
    const open = (await agent.get(helpdesk + '/requests?view=open').expect(200)).body.items;
    expect(open.map((r: { id: string }) => r.id)).not.toContain(fresh.id);
    expect(open.map((r: { id: string }) => r.id)).toContain(plain.id);
    const entries = (await agent.get(helpdesk + '/requests/' + fresh.id).expect(200)).body.entries;
    expect(entries.map((e: { body: string }) => e.body)).toContain('Fixed');
    const reopened = (
      await agent
        .patch(helpdesk + '/requests/' + fresh.id)
        .send({ version: fixed.version, status: 'looking' })
        .expect(200)
    ).body;
    expect(reopened.status).toBe('looking');
  } finally {
    await t.cleanup();
  }
});

it('keeps another organisation’s request workflow out of a request', async () => {
  const a = await setup();
  const b = await setup();
  try {
    await a.agent.put('/api/config/workflows/request').send(workflow).expect(200);
    const request = await b.raise();
    // Organisation B has no workflow, so A's states mean nothing there, and A cannot see B's request.
    expect(request.status).toBe('new');
    await b.agent
      .patch(helpdesk + '/requests/' + request.id)
      .send({ version: request.version, status: 'looking' })
      .expect(422);
    await a.agent
      .patch(helpdesk + '/requests/' + request.id)
      .send({ version: request.version, status: 'looking' })
      .expect(404);
    await a.agent.get(helpdesk + '/requests/' + request.id).expect(404);
  } finally {
    await a.t.cleanup();
    await b.t.cleanup();
  }
});

it('completes a request into its workflow’s done state when its job finishes, and reopens it', async () => {
  const { t, agent, raise } = await setup();
  try {
    await agent.put('/api/config/workflows/request').send(workflow).expect(200);
    await agent
      .put('/api/config/workflows/work_order')
      .send({
        entityType: 'work_order',
        name: 'Jobs',
        states: [
          { key: 'queued', label: 'Queued', category: 'open', initial: true, position: 0 },
          { key: 'finished', label: 'Finished', category: 'done', position: 1 },
        ],
        transitions: [move('queued', 'finished', 'Finish'), move('finished', 'queued', 'Reopen')],
      })
      .expect(200);
    const request = await raise();
    const converted = (
      await agent
        .post('/api/work-orders/from-request/' + request.id)
        .send({ submissionId: randomUUID(), requestVersion: request.version, jobs: [{}] })
        .expect(201)
    ).body;
    const job = converted[0];
    expect((await agent.get(helpdesk + '/requests/' + request.id).expect(200)).body.status).toBe('looking');
    const done = (
      await agent
        .post(`/api/work-orders/${job.id}/status`)
        .send({ version: job.version, status: 'finished' })
        .expect(201)
    ).body;
    const after = (await agent.get(helpdesk + '/requests/' + request.id).expect(200)).body;
    expect(after.status).toBe('fixed');
    expect(after.statusLabel).toBe('Fixed');
    await agent.post(`/api/work-orders/${job.id}/status`).send({ version: done.version, status: 'queued' }).expect(201);
    const reopened = (await agent.get(helpdesk + '/requests/' + request.id).expect(200)).body;
    // No built-in in_progress state in this workflow, so the first active state is used.
    expect(reopened.status).toBe('looking');
  } finally {
    await t.cleanup();
  }
});

it('treats a custom cancelled state as closed for comments and merging, and lets a dropped state be recovered', async () => {
  const { t, agent, raise } = await setup();
  try {
    await agent.put('/api/config/workflows/request').send(workflow).expect(200);
    const first = await raise();
    const second = await raise();
    const declined = (
      await agent
        .patch(helpdesk + '/requests/' + first.id)
        .send({ version: first.version, status: 'declined', note: 'Not ours' })
        .expect(200)
    ).body;
    await agent
      .post(helpdesk + '/requests/' + first.id + '/comments')
      .send({ body: 'Hello', internal: false })
      .expect(422);
    await agent
      .post(helpdesk + '/requests/' + second.id + '/merge')
      .send({ version: second.version, targetId: first.id, targetVersion: declined.version })
      .expect(422);

    // The key `merged` is reserved.
    await agent
      .put('/api/config/workflows/request')
      .send({ ...workflow, states: [{ ...workflow.states[0], key: 'merged' }, ...workflow.states.slice(1)] })
      .expect(422);

    // Dropping a state the request is in leaves it with the built-in moves.
    await agent
      .put('/api/config/workflows/request')
      .send({
        ...workflow,
        states: workflow.states.filter((s) => s.key !== 'declined'),
        transitions: workflow.transitions.filter((m) => m.to !== 'declined'),
      })
      .expect(200);
    const orphan = (await agent.get(helpdesk + '/requests/' + first.id).expect(200)).body;
    expect(orphan.moves.map((m: { status: string }) => m.status)).toContain('in_progress');
  } finally {
    await t.cleanup();
  }
});

it('offers the workflow’s statuses to a bulk change and applies them row by row', async () => {
  const { t, agent, raise } = await setup();
  const other = await setup();
  try {
    const builtInBody = (await agent.get(helpdesk + '/queue-filters').expect(200)).body;
    const builtIn = builtInBody.statuses;
    const builtInWorkflow = builtInBody.workflow;
    expect(builtIn.map((s: { status: string }) => s.status)).toEqual([
      'in_progress',
      'completed',
      'closed',
      'rejected',
    ]);

    await agent.put('/api/config/workflows/request').send(workflow).expect(200);
    const options = (await agent.get(helpdesk + '/queue-filters').expect(200)).body.statuses;
    expect(options).toEqual([
      { status: 'closed', label: 'Closed', requireReason: false },
      { status: 'completed', label: 'Completed', requireReason: false },
      { status: 'declined', label: 'Declined', requireReason: true },
      { status: 'fixed', label: 'Fixed', requireReason: false },
      { status: 'in_progress', label: 'In progress', requireReason: false },
      { status: 'looking', label: 'Looking into it', requireReason: false },
      { status: 'rejected', label: 'Rejected', requireReason: true },
    ]);
    // Another organisation does not see this organisation's statuses.
    const view = (await agent.get(helpdesk + '/queue-filters').expect(200)).body.workflow;
    expect(view.labels.looking).toBe('Looking into it');
    expect(view.lanes.map((l: { key: string }) => l.key)).toContain('looking');
    expect(builtInWorkflow).toBeNull();
    const foreignBody = (await other.agent.get(helpdesk + '/queue-filters').expect(200)).body;
    expect(foreignBody.workflow).toBeNull();
    const foreign = foreignBody.statuses;
    expect(foreign.map((s: { status: string }) => s.status)).toEqual([
      'in_progress',
      'completed',
      'closed',
      'rejected',
    ]);

    const [a, b] = [await raise(), await raise()];
    const result = (
      await agent
        .post(helpdesk + '/requests/bulk')
        .send({
          action: 'status',
          status: 'looking',
          items: [
            { id: a.id, version: a.version },
            { id: b.id, version: b.version },
          ],
        })
        .expect(201)
    ).body;
    expect(result.succeeded).toBe(2);
    // A move the workflow does not have is reported for that row, and a request in another organisation is not found.
    const again = (
      await agent
        .post(helpdesk + '/requests/bulk')
        .send({ action: 'status', status: 'declined', note: 'No', items: [{ id: a.id, version: a.version + 1 }] })
        .expect(201)
    ).body;
    expect(again.results[0]).toMatchObject({ ok: false, status: 422 });
    const foreignRows = (
      await other.agent
        .post(helpdesk + '/requests/bulk')
        .send({ action: 'status', status: 'looking', items: [{ id: a.id, version: a.version }] })
        .expect(201)
    ).body;
    expect(foreignRows.results[0]).toMatchObject({ ok: false, status: 404 });
  } finally {
    await other.t.cleanup();
    await t.cleanup();
  }
});
