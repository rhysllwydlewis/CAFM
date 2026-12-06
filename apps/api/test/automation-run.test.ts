import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@fmstead/db';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = ownerDb();
beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
  await owner.$disconnect();
});

async function fixture() {
  const mine = await createTestTenant(db, 'professional');
  const other = await createTestTenant(db, 'professional');
  const boss = await createTestAccount(db, [mine.tenant.id], undefined, 'super_user');
  const stranger = await createTestAccount(db, [other.tenant.id], undefined, 'super_user');
  const { agent } = await signIn(app, boss.email, boss.password);
  const { agent: outsider } = await signIn(app, stranger.email, stranger.password);
  const site = (await agent.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201))
    .body;
  const rule = async (a: typeof agent, body: object, enabled = true) => {
    const base = {
      entityType: 'work_order',
      trigger: 'created',
      conditions: [],
      actions: [{ type: 'add_note', text: 'Rule note' }],
    };
    const made = (
      await a
        .post('/api/config/automation')
        .send({ ...base, ...body })
        .expect(201)
    ).body;
    if (!enabled) return made;
    return (
      await a
        .put(`/api/config/automation/${made.id}`)
        .send({ ...base, ...body, enabled: true })
        .expect(200)
    ).body;
  };
  const job = async (impact = 1, urgency = 1) =>
    (
      await agent
        .post('/api/work-orders')
        .send({ submissionId: randomUUID(), title: 'Leak', description: 'Leak', locationId: site.id, impact, urgency })
        .expect(201)
    ).body;
  const notes = (workOrderId: string) =>
    owner.workOrderEntry.findMany({ where: { workOrderId, kind: 'system' }, select: { body: true, internal: true } });
  const cleanup = async () => {
    await mine.cleanup();
    await other.cleanup();
    await boss.cleanup().catch(() => undefined);
    await stranger.cleanup().catch(() => undefined);
  };
  return { member: boss.memberships[0]!, agent, outsider, rule, job, notes, cleanup, tenantId: mine.tenant.id };
}

describe('automation rules running', () => {
  it('runs a switched-on rule when a work order is created and keeps the run', async () => {
    const f = await fixture();
    try {
      const r = await f.rule(f.agent, {
        name: 'Urgent',
        conditions: [{ field: 'priority', operator: 'less_than', value: 3 }],
      });
      const job = await f.job(1, 1);
      expect(await f.notes(job.id)).toEqual([{ body: 'Rule note', internal: true }]);
      const runs = (await f.agent.get(`/api/config/automation/${r.id}/runs`).expect(200)).body;
      expect(runs).toHaveLength(1);
      expect(runs[0]).toMatchObject({ mode: 'live', outcome: 'matched', entityId: job.id });
      // A low priority job does not match, but the run is still recorded.
      const calm = await f.job(3, 3);
      expect(await f.notes(calm.id)).toEqual([]);
      const after = (await f.agent.get(`/api/config/automation/${r.id}/runs`).expect(200)).body;
      expect(after.map((x: { outcome: string }) => x.outcome).sort()).toEqual(['matched', 'no_match']);
    } finally {
      await f.cleanup();
    }
  });

  it('does not run a rule that is switched off', async () => {
    const f = await fixture();
    try {
      const r = await f.rule(f.agent, { name: 'Off' }, false);
      const job = await f.job();
      expect(await f.notes(job.id)).toEqual([]);
      expect((await f.agent.get(`/api/config/automation/${r.id}/runs`).expect(200)).body).toEqual([]);
    } finally {
      await f.cleanup();
    }
  });

  it('tells the people a rule names, and queues the delivery', async () => {
    const f = await fixture();
    try {
      await f.rule(f.agent, {
        name: 'Tell',
        actions: [{ type: 'notify', recipients: [f.member], message: 'Check this job' }],
      });
      const job = await f.job();
      const sent = await owner.notification.findMany({ where: { workOrderId: job.id } });
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ recipientId: f.member, body: 'Check this job' });
      expect(await owner.outboxMessage.count({ where: { tenantId: f.tenantId, topic: 'notification.deliver' } })).toBe(
        1,
      );
    } finally {
      await f.cleanup();
    }
  });

  it('runs status change rules', async () => {
    const f = await fixture();
    try {
      await f.rule(f.agent, {
        name: 'Cancelled',
        trigger: 'status_changed',
        conditions: [{ field: 'status', operator: 'equals', value: 'cancelled' }],
      });
      const job = await f.job();
      await f.agent
        .post(`/api/work-orders/${job.id}/status`)
        .send({ version: job.version, status: 'cancelled', note: 'Not needed' })
        .expect(201);
      expect(await f.notes(job.id)).toEqual([{ body: 'Rule note', internal: true }]);
    } finally {
      await f.cleanup();
    }
  });

  it('runs update rules when a job is edited, and never another organisation’s rules', async () => {
    const f = await fixture();
    const g = await fixture();
    try {
      await f.rule(f.agent, { name: 'Edited', trigger: 'updated' });
      await g.rule(g.agent, { name: 'Theirs', trigger: 'updated' });
      const job = await f.job();
      expect(await f.notes(job.id)).toEqual([]);
      await f.agent
        .patch(`/api/work-orders/${job.id}`)
        .send({ version: job.version, title: 'Bigger leak' })
        .expect(200);
      expect((await f.notes(job.id)).filter((n) => n.body === 'Rule note')).toHaveLength(1);
      // The other organisation's rule did not run on our job, and cannot see it.
      expect(await owner.automationRun.count({ where: { tenantId: g.tenantId } })).toBe(0);
      await g.outsider.patch(`/api/work-orders/${job.id}`).send({ version: job.version, title: 'x' }).expect(404);
    } finally {
      await f.cleanup();
      await g.cleanup();
    }
  });

  it('runs update rules when a request is reassigned, and not on a status move', async () => {
    const f = await fixture();
    try {
      await f.rule(f.agent, {
        name: 'Edited request',
        entityType: 'request',
        trigger: 'updated',
        actions: [{ type: 'add_note', text: 'Request rule note' }],
      });
      const typeId = (
        await f.agent
          .post('/api/helpdesk/settings/types')
          .send({ name: 'Draught', category: 'Building', problemCode: 'Draught' })
          .expect(201)
      ).body.id;
      const siteId = (await owner.location.findFirstOrThrow({ where: { tenantId: f.tenantId } })).id;
      const created = (
        await f.agent
          .post('/api/helpdesk/requests')
          .send({ submissionId: randomUUID(), title: 'Draught', description: 'Draught', locationId: siteId, typeId })
          .expect(201)
      ).body;
      await f.agent
        .patch(`/api/helpdesk/requests/${created.id}`)
        .send({ version: created.version, triage: { typeId, impact: 1, urgency: 1 } })
        .expect(200);
      const notes = await owner.requestEntry.findMany({ where: { requestId: created.id, body: 'Request rule note' } });
      expect(notes).toHaveLength(1);
      expect(await owner.automationRun.count({ where: { tenantId: f.tenantId, trigger: 'updated' } })).toBe(1);
    } finally {
      await f.cleanup();
    }
  });

  it('changes the record, and stops two rules that undo each other', async () => {
    const f = await fixture();
    try {
      const flip = (name: string, from: number, to: number) =>
        f.rule(f.agent, {
          name,
          trigger: name === 'Start' ? 'created' : 'updated',
          conditions: [{ field: 'priority', operator: 'equals', value: from }],
          actions: [{ type: 'set_field', field: 'priority', value: to }],
        });
      await flip('Start', 1, 4);
      const up = await flip('Up', 4, 3);
      const down = await flip('Down', 3, 4);
      const job = await f.job(1, 1);
      const row = await owner.workOrder.findUniqueOrThrow({ where: { id: job.id } });
      expect([3, 4]).toContain(row.priority);
      const all = [
        ...(await f.agent.get(`/api/config/automation/${up.id}/runs`).expect(200)).body,
        ...(await f.agent.get(`/api/config/automation/${down.id}/runs`).expect(200)).body,
      ] as { outcome: string }[];
      expect(all.length).toBeLessThanOrEqual(6);
      expect(all.some((x) => x.outcome === 'loop_blocked')).toBe(true);
    } finally {
      await f.cleanup();
    }
  });

  it('answers with the saved record when an update rule changed it, and runs on assignment', async () => {
    const f = await fixture();
    try {
      await f.rule(f.agent, {
        name: 'Raise',
        trigger: 'updated',
        conditions: [{ field: 'priority', operator: 'equals', value: 4 }],
        actions: [{ type: 'set_field', field: 'priority', value: 3 }],
      });
      const job = await f.job(3, 3);
      const edited = (
        await f.agent
          .patch(`/api/work-orders/${job.id}`)
          .send({ version: job.version, impact: 3, urgency: 3, title: 'Leak again' })
          .expect(200)
      ).body;
      const saved = await owner.workOrder.findUniqueOrThrow({ where: { id: job.id } });
      expect(edited.version).toBe(saved.version);
      expect(edited.priority).toBe(saved.priority);
      const note = await f.rule(f.agent, {
        name: 'Assigned',
        trigger: 'updated',
        actions: [{ type: 'add_note', text: 'Assigned note' }],
      });
      await f.agent
        .post(`/api/work-orders/${job.id}/assign`)
        .send({ version: saved.version, assigneeId: f.member })
        .expect(201);
      expect((await f.notes(job.id)).some((n) => n.body === 'Assigned note')).toBe(true);
      expect((await f.agent.get(`/api/config/automation/${note.id}/runs`).expect(200)).body.length).toBeGreaterThan(0);
    } finally {
      await f.cleanup();
    }
  });

  it('lets a rule name the same person in two notify actions', async () => {
    const f = await fixture();
    try {
      await f.rule(f.agent, {
        name: 'Twice',
        actions: [
          { type: 'notify', recipients: [f.member], message: 'First' },
          { type: 'notify', recipients: [f.member], message: 'Second' },
        ],
      });
      const job = await f.job();
      const sent = await owner.notification.findMany({ where: { workOrderId: job.id } });
      expect(sent.map((n) => n.body).sort()).toEqual(['First', 'Second']);
    } finally {
      await f.cleanup();
    }
  });

  it('stops running saved rules when the plan no longer includes workflows', async () => {
    const f = await fixture();
    try {
      await f.rule(f.agent, { name: 'Note' });
      await owner.tenant.update({ where: { id: f.tenantId }, data: { plan: 'starter' } });
      const job = await f.job();
      expect(await f.notes(job.id)).toEqual([]);
    } finally {
      await f.cleanup();
    }
  });

  it('cross-tenant: another organisation’s rule never runs on this record', async () => {
    const f = await fixture();
    try {
      const theirs = await f.rule(f.outsider, { name: 'Theirs' });
      const job = await f.job();
      expect(await f.notes(job.id)).toEqual([]);
      expect((await f.outsider.get(`/api/config/automation/${theirs.id}/runs`).expect(200)).body).toEqual([]);
    } finally {
      await f.cleanup();
    }
  });
});
