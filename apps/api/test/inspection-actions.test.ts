import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { addDays, localDate } from '@fmstead/shared';
import { createTestAccount, createTestTenant, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const templates = '/api/inspections/templates';
const inspections = '/api/inspections';
const actions = '/api/inspections/actions';
const schedules = '/api/inspections/schedules';
const today = () => localDate(new Date(), 'Europe/London');

beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

async function fixture(plan = 'professional') {
  const mine = await createTestTenant(db, plan);
  const other = await createTestTenant(db, plan);
  const [admin, officer, tech, requester, outsider] = await Promise.all([
    createTestAccount(db, [mine.tenant.id], undefined, 'super_user'),
    createTestAccount(db, [mine.tenant.id], undefined, 'compliance'),
    createTestAccount(db, [mine.tenant.id], undefined, 'technician'),
    createTestAccount(db, [mine.tenant.id], undefined, 'requester'),
    createTestAccount(db, [other.tenant.id], undefined, 'super_user'),
  ]);
  const logIn = async (a: { email: string; password: string }) => (await signIn(app, a.email, a.password)).agent;
  const [adminA, officerA, techA, requesterA, outsiderA] = await Promise.all(
    [admin, officer, tech, requester, outsider].map(logIn),
  );
  const site = (
    await adminA!.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201)
  ).body;
  await adminA!
    .put('/api/locations/access/' + tech.memberships[0])
    .send({ locationIds: [site.id] })
    .expect(200);
  return {
    adminA: adminA!,
    officerA: officerA!,
    techA: techA!,
    requesterA: requesterA!,
    outsiderA: outsiderA!,
    site,
    techMembershipId: tech.memberships[0]!,
    requesterMembershipId: requester.memberships[0]!,
    tenantId: mine.tenant.id,
    cleanup: async () => {
      await mine.cleanup();
      await other.cleanup();
    },
  };
}

const formBody = (overrides: Record<string, unknown> = {}) => ({
  name: 'Fire door check',
  scoring: 'pass_fail',
  passMarkPercent: 80,
  sections: [
    {
      title: 'Doors',
      items: [
        { key: 'closes', label: 'Door closes fully', kind: 'pass_fail', evidenceOnFail: true },
        { key: 'seals', label: 'Smoke seals intact', kind: 'yes_no' },
        { key: 'count', label: 'Doors checked', kind: 'number', required: false },
      ],
    },
  ],
  ...overrides,
});

/** A form, an inspection of it assigned to the technician, and answers that fail one question and pass another. */
async function failedInspection(f: Awaited<ReturnType<typeof fixture>>) {
  const form = (await f.officerA.post(templates).send(formBody()).expect(201)).body;
  const created = (
    await f.officerA
      .post(inspections)
      .send({ templateId: form.id, locationId: f.site.id, assigneeId: f.techMembershipId })
      .expect(201)
  ).body;
  const saved = (
    await f.techA
      .put(`${inspections}/${created.id}/answers`)
      .send({
        version: created.version,
        answers: [
          { key: 'closes', value: 'fail', note: 'Gap at the top hinge' },
          { key: 'seals', value: 'yes' },
        ],
      })
      .expect(200)
  ).body;
  const done = (
    await f.techA.post(`${inspections}/${created.id}/complete`).send({ version: saved.version }).expect(201)
  ).body;
  return { form, inspection: done };
}

describe('inspection actions', () => {
  it('raises an action for each failed question when an inspection is completed, once', async () => {
    const f = await fixture();
    try {
      const { inspection } = await failedInspection(f);
      const list = (await f.officerA.get(`${actions}?inspectionId=${inspection.id}`).expect(200)).body;
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        itemKey: 'closes',
        title: 'Put right: Door closes fully',
        description: 'Gap at the top hinge',
        priority: 'medium',
        status: 'open',
        dueOn: addDays(today(), 14),
        inspectionNumber: inspection.number,
      });
      const detail = (await f.techA.get(`${inspections}/${inspection.id}`).expect(200)).body;
      expect(detail.actions).toHaveLength(1);
      const events = await withTenant(db, f.tenantId, (tx) =>
        tx.auditEvent.findMany({ where: { action: 'inspection.complete', entityId: inspection.id } }),
      );
      expect(JSON.stringify(events[0]!.changes)).toContain('"actionsRaised":1');
    } finally {
      await f.cleanup();
    }
  });

  it('shows and lets a technician work an action given to them on an inspection that is not theirs', async () => {
    const f = await fixture();
    try {
      const form = (await f.officerA.post(templates).send(formBody()).expect(201)).body;
      const inspection = (
        await f.officerA.post(inspections).send({ templateId: form.id, locationId: f.site.id }).expect(201)
      ).body;
      const given = (
        await f.officerA
          .post(actions)
          .send({
            inspectionId: inspection.id,
            title: 'Replace the seal',
            priority: 'high',
            assigneeId: f.techMembershipId,
          })
          .expect(201)
      ).body;
      await f.officerA
        .post(actions)
        .send({ inspectionId: inspection.id, title: 'Not for the technician', priority: 'low' })
        .expect(201);
      const mine = (await f.techA.get(actions).expect(200)).body;
      expect(mine.map((a: { id: string }) => a.id)).toEqual([given.id]);
      await f.techA.put(`${actions}/${given.id}`).send({ version: given.version, status: 'in_progress' }).expect(200);
      await f.outsiderA.get(actions).expect(200).expect([]);
    } finally {
      await f.cleanup();
    }
  });

  it('lets the assignee work an action, but only a manager change its priority, due day or owner', async () => {
    const f = await fixture();
    try {
      const { inspection } = await failedInspection(f);
      const action = (await f.techA.get(`${actions}?mine=0`).expect(200)).body[0];
      await f.techA.put(`${actions}/${action.id}`).send({ version: action.version, priority: 'urgent' }).expect(422);
      await f.techA.put(`${actions}/${action.id}`).send({ version: action.version, dueOn: '2030-01-01' }).expect(422);
      const started = (
        await f.techA
          .put(`${actions}/${action.id}`)
          .send({ version: action.version, status: 'in_progress' })
          .expect(200)
      ).body;
      expect(started).toMatchObject({ status: 'in_progress', closedAt: null });
      await f.techA.put(`${actions}/${action.id}`).send({ version: action.version, status: 'done' }).expect(409);
      const done = (
        await f.techA
          .put(`${actions}/${action.id}`)
          .send({ version: started.version, status: 'done', closedNote: 'Hinge adjusted' })
          .expect(200)
      ).body;
      expect(done).toMatchObject({ status: 'done', closedNote: 'Hinge adjusted' });
      expect(done.closedAt).not.toBeNull();
      // Closed work stays closed for the assignee, and a manager can reopen it.
      await f.techA.put(`${actions}/${action.id}`).send({ version: done.version, status: 'open' }).expect(422);
      const reopened = (
        await f.officerA
          .put(`${actions}/${action.id}`)
          .send({ version: done.version, status: 'open', priority: 'high', assigneeId: f.techMembershipId })
          .expect(200)
      ).body;
      expect(reopened).toMatchObject({ status: 'open', priority: 'high', closedAt: null, closedNote: null });
      expect(reopened.assigneeName).not.toBeNull();
      const audited = await withTenant(db, f.tenantId, (tx) =>
        tx.auditEvent.count({ where: { action: 'inspection_action.update', entityId: action.id } }),
      );
      expect(audited).toBe(3);
      expect(inspection.status).toBe('completed');
    } finally {
      await f.cleanup();
    }
  });

  it('lets a manager add an action by hand, for a question once, and refuses a person who cannot inspect', async () => {
    const f = await fixture();
    try {
      const { inspection } = await failedInspection(f);
      const made = (
        await f.officerA
          .post(actions)
          .send({ inspectionId: inspection.id, title: 'Replace the closer', priority: 'urgent' })
          .expect(201)
      ).body;
      expect(made).toMatchObject({ itemKey: null, priority: 'urgent', dueOn: addDays(today(), 1) });
      await f.officerA
        .post(actions)
        .send({ inspectionId: inspection.id, title: 'Again', itemKey: 'closes' })
        .expect(422);
      await f.officerA
        .post(actions)
        .send({ inspectionId: inspection.id, title: 'Odd', itemKey: 'nothing' })
        .expect(422);
      await f.officerA
        .post(actions)
        .send({ inspectionId: inspection.id, title: 'Wrong person', assigneeId: f.requesterMembershipId })
        .expect(422);
      await f.officerA.post(actions).send({ inspectionId: inspection.id, title: '' }).expect(400);
      await f.officerA.get(`${actions}?status=bogus`).expect(400);
    } finally {
      await f.cleanup();
    }
  });

  it('refuses a new action on a cancelled inspection', async () => {
    const f = await fixture();
    try {
      const form = (await f.officerA.post(templates).send(formBody()).expect(201)).body;
      const made = (await f.officerA.post(inspections).send({ templateId: form.id, locationId: f.site.id }).expect(201))
        .body;
      await f.officerA.post(actions).send({ inspectionId: made.id, title: 'Before' }).expect(201);
      await f.officerA.post(`${inspections}/${made.id}/cancel`).send({ version: made.version }).expect(201);
      await f.officerA.post(actions).send({ inspectionId: made.id, title: 'After' }).expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('checks permissions and the plan, and keeps one organisation out of another', async () => {
    const f = await fixture();
    const starter = await fixture('starter');
    try {
      const { inspection } = await failedInspection(f);
      const action = (await f.officerA.get(actions).expect(200)).body[0];
      await f.techA.post(actions).send({ inspectionId: inspection.id, title: 'No' }).expect(403);
      for (const call of [
        f.requesterA.get(actions),
        f.requesterA.put(`${actions}/${action.id}`).send({ version: 1, status: 'done' }),
        f.requesterA.post(actions).send({ inspectionId: inspection.id, title: 'No' }),
        starter.adminA.get(actions),
      ]) {
        expect((await call).status).toBe(403);
      }
      expect((await f.outsiderA.get(actions).expect(200)).body).toEqual([]);
      await f.outsiderA.put(`${actions}/${action.id}`).send({ version: 1, status: 'done' }).expect(404);
      await f.outsiderA.post(actions).send({ inspectionId: inspection.id, title: 'Cross' }).expect(404);
    } finally {
      await f.cleanup();
      await starter.cleanup();
    }
  });
});

describe('inspection schedules', () => {
  const scheduleBody = (f: Awaited<ReturnType<typeof fixture>>, formId: string, overrides = {}) => ({
    name: 'Weekly fire door check',
    templateId: formId,
    locationId: f.site.id,
    unit: 'week',
    interval: 1,
    startOn: addDays(today(), 3),
    leadDays: 7,
    ...overrides,
  });

  it('raises an inspection ahead of each due day, once, and shows the next due day', async () => {
    const f = await fixture();
    try {
      const form = (await f.officerA.post(templates).send(formBody()).expect(201)).body;
      const start = addDays(today(), 3);
      const made = (
        await f.officerA
          .post(schedules)
          .send(scheduleBody(f, form.id, { assigneeId: f.techMembershipId }))
          .expect(201)
      ).body;
      expect(made).toMatchObject({ name: 'Weekly fire door check', nextDueOn: start, active: true, raised: 1 });
      // Due in 3 days and in 10 days: the second is beyond a 7 day lead, so only the first is raised.
      const raised = (await f.officerA.get(inspections).expect(200)).body;
      expect(raised.map((r: { scheduledOn: string }) => r.scheduledOn)).toEqual([start]);
      expect(raised[0]).toMatchObject({ status: 'scheduled', assigneeName: expect.any(String) });
    } finally {
      await f.cleanup();
    }
  });

  it('refuses a clash of names, a stale version, and a form, place or person that will not do', async () => {
    const f = await fixture();
    try {
      const form = (await f.officerA.post(templates).send(formBody()).expect(201)).body;
      const made = (await f.officerA.post(schedules).send(scheduleBody(f, form.id)).expect(201)).body;
      await f.officerA.post(schedules).send(scheduleBody(f, form.id)).expect(409);
      await f.officerA
        .post(schedules)
        .send(scheduleBody(f, form.id, { name: 'Other', assigneeId: f.requesterMembershipId }))
        .expect(422);
      await f.officerA
        .post(schedules)
        .send(scheduleBody(f, '0190a5a0-0000-7000-8000-000000000000', { name: 'Other' }))
        .expect(404);
      await f.officerA
        .post(schedules)
        .send(scheduleBody(f, form.id, { name: 'Ends early', endsOn: addDays(today(), 1) }))
        .expect(400);
      await f.officerA
        .post(schedules)
        .send(scheduleBody(f, form.id, { name: 'Bad', interval: 0 }))
        .expect(400);
      const edit = { ...scheduleBody(f, form.id), version: made.version, active: false };
      const switchedOff = (await f.officerA.put(`${schedules}/${made.id}`).send(edit).expect(200)).body;
      expect(switchedOff).toMatchObject({ active: false, nextDueOn: null, raised: 0 });
      await f.officerA.put(`${schedules}/${made.id}`).send(edit).expect(409);
    } finally {
      await f.cleanup();
    }
  });

  it('can still switch a schedule off after its form is retired, but not point it at a retired form', async () => {
    const f = await fixture();
    try {
      const form = (await f.officerA.post(templates).send(formBody()).expect(201)).body;
      const other = (
        await f.officerA
          .post(templates)
          .send(formBody({ name: 'Other form' }))
          .expect(201)
      ).body;
      const made = (await f.officerA.post(schedules).send(scheduleBody(f, form.id)).expect(201)).body;
      await f.officerA.delete(`${templates}/${form.id}`).expect(200);
      const body = { ...scheduleBody(f, form.id), version: made.version, active: false };
      const off = (await f.officerA.put(`${schedules}/${made.id}`).send(body).expect(200)).body;
      expect(off).toMatchObject({ active: false, raised: 0 });
      // Switching it back on, or choosing the retired form again, is refused.
      await f.officerA
        .put(`${schedules}/${made.id}`)
        .send({ ...body, version: off.version, active: true })
        .expect(404);
      await f.officerA
        .put(`${schedules}/${made.id}`)
        .send({ ...body, version: off.version, templateId: other.id, active: true })
        .expect(200);
    } finally {
      await f.cleanup();
    }
  });

  it('checks permissions and the plan, and keeps one organisation out of another', async () => {
    const f = await fixture();
    const starter = await fixture('starter');
    try {
      const form = (await f.officerA.post(templates).send(formBody()).expect(201)).body;
      const made = (await f.officerA.post(schedules).send(scheduleBody(f, form.id)).expect(201)).body;
      await f.techA.get(schedules).expect(200);
      await f.techA
        .post(schedules)
        .send(scheduleBody(f, form.id, { name: 'No' }))
        .expect(403);
      await f.techA
        .put(`${schedules}/${made.id}`)
        .send({ ...scheduleBody(f, form.id), version: made.version, active: true })
        .expect(403);
      for (const call of [
        f.requesterA.get(schedules),
        f.requesterA.get(`${schedules}/${made.id}`),
        starter.adminA.get(schedules),
      ]) {
        expect((await call).status).toBe(403);
      }
      expect((await f.outsiderA.get(schedules).expect(200)).body).toEqual([]);
      await f.outsiderA.get(`${schedules}/${made.id}`).expect(404);
      await f.outsiderA
        .put(`${schedules}/${made.id}`)
        .send({ ...scheduleBody(f, form.id), version: made.version, active: true })
        .expect(404);
      await f.outsiderA
        .post(schedules)
        .send(scheduleBody(f, form.id, { name: 'Cross' }))
        .expect(404);
    } finally {
      await f.cleanup();
      await starter.cleanup();
    }
  });
});
