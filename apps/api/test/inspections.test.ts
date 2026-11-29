import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { createTestAccount, createTestTenant, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const templates = '/api/inspections/templates';
const inspections = '/api/inspections';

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

describe('inspections', () => {
  it('builds a form, runs an inspection, scores it and completes it', async () => {
    const f = await fixture();
    try {
      const form = (await f.officerA.post(templates).send(formBody()).expect(201)).body;
      const created = (
        await f.officerA
          .post(inspections)
          .send({ templateId: form.id, locationId: f.site.id, assigneeId: f.techMembershipId })
          .expect(201)
      ).body;
      expect(created).toMatchObject({ status: 'scheduled', templateName: 'Fire door check' });
      expect(created.number).toMatch(/^INS-\d{4}$/);

      // Editing the form afterwards does not change the inspection already created from it.
      await f.officerA
        .put(`${templates}/${form.id}`)
        .send({ ...formBody({ name: 'Renamed' }), version: form.version })
        .expect(200);
      const seen = (await f.techA.get(`${inspections}/${created.id}`).expect(200)).body;
      expect(seen.sections[0].items).toHaveLength(3);
      expect(seen.templateName).toBe('Fire door check');

      let saved = (
        await f.techA
          .put(`${inspections}/${created.id}/answers`)
          .send({
            version: seen.version,
            answers: [
              { key: 'closes', value: 'fail' },
              { key: 'count', number: 4 },
            ],
          })
          .expect(200)
      ).body;
      expect(saved.status).toBe('in_progress');

      // A required question is blank, and a failed question needs a note.
      const incomplete = await f.techA.post(`${inspections}/${created.id}/complete`).send({ version: saved.version });
      expect(incomplete.status).toBe(422);
      expect(incomplete.body.missing.sort()).toEqual(['closes', 'seals']);

      saved = (
        await f.techA
          .put(`${inspections}/${created.id}/answers`)
          .send({
            version: saved.version,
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
      expect(done).toMatchObject({ status: 'completed', outcome: 'fail', scorePercent: 50 });
      await f.techA
        .put(`${inspections}/${created.id}/answers`)
        .send({ version: done.version, answers: [] })
        .expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('rejects answers a question cannot take and stale versions', async () => {
    const f = await fixture();
    try {
      const form = (await f.officerA.post(templates).send(formBody()).expect(201)).body;
      const ins = (await f.officerA.post(inspections).send({ templateId: form.id, locationId: f.site.id }).expect(201))
        .body;
      const put = (answers: unknown[], version = ins.version) =>
        f.officerA.put(`${inspections}/${ins.id}/answers`).send({ version, answers });
      await put([{ key: 'closes', value: 'yes' }]).expect(422);
      await put([{ key: 'nope', value: 'pass' }]).expect(422);
      await put([{ key: 'count', value: 'pass' }]).expect(422);
      await put([{ key: 'closes', value: 'pass' }], 99).expect(409);
      await f.officerA
        .post(templates)
        .send(
          formBody({
            sections: [
              {
                title: 'A',
                items: [
                  { key: 'a', label: 'A', kind: 'text' },
                  { key: 'a', label: 'B', kind: 'text' },
                ],
              },
            ],
          }),
        )
        .expect(400);
    } finally {
      await f.cleanup();
    }
  });

  it('shows a technician only the inspections assigned to them, and records changed answers', async () => {
    const f = await fixture();
    try {
      const form = (await f.officerA.post(templates).send(formBody()).expect(201)).body;
      const mineRow = (
        await f.officerA
          .post(inspections)
          .send({ templateId: form.id, locationId: f.site.id, assigneeId: f.techMembershipId })
          .expect(201)
      ).body;
      const theirs = (
        await f.officerA.post(inspections).send({ templateId: form.id, locationId: f.site.id }).expect(201)
      ).body;
      expect((await f.techA.get(inspections).expect(200)).body.map((r: { id: string }) => r.id)).toEqual([mineRow.id]);
      await f.techA.get(`${inspections}/${theirs.id}`).expect(404);
      await f.techA.get(`${inspections}/${mineRow.id}`).expect(200);
      expect((await f.officerA.get(inspections).expect(200)).body).toHaveLength(2);

      // Changing an answer already given leaves an audit event holding the old one.
      const first = (
        await f.techA
          .put(`${inspections}/${mineRow.id}/answers`)
          .send({ version: 1, answers: [{ key: 'closes', value: 'fail', note: 'Gap at the hinge' }] })
          .expect(200)
      ).body;
      await f.techA
        .put(`${inspections}/${mineRow.id}/answers`)
        .send({ version: first.version, answers: [{ key: 'closes', value: 'pass' }] })
        .expect(200);
      const events = await withTenant(db, f.tenantId, (tx) =>
        tx.auditEvent.findMany({ where: { action: 'inspection.answers_changed', entityId: mineRow.id } }),
      );
      expect(events).toHaveLength(1);
      expect(JSON.stringify(events[0]!.changes)).toContain('Gap at the hinge');
    } finally {
      await f.cleanup();
    }
  });

  it('refuses an assignee who cannot see the place, and the same question twice in one save', async () => {
    const f = await fixture();
    try {
      const form = (await f.officerA.post(templates).send(formBody()).expect(201)).body;
      const annex = (
        await f.adminA.post('/api/locations').send({ code: 'ANNEX', name: 'Annex', kind: 'site' }).expect(201)
      ).body;
      // The technician has no access to the annex, so they could never open the inspection.
      await f.officerA
        .post(inspections)
        .send({ templateId: form.id, locationId: annex.id, assigneeId: f.techMembershipId })
        .expect(422);
      await f.officerA
        .post(inspections)
        .send({ templateId: form.id, locationId: f.site.id, assigneeId: f.techMembershipId })
        .expect(201);
      const ins = (await f.officerA.post(inspections).send({ templateId: form.id, locationId: annex.id }).expect(201))
        .body;
      await f.officerA
        .put(`${inspections}/${ins.id}/answers`)
        .send({
          version: ins.version,
          answers: [
            { key: 'closes', value: 'fail', note: 'x' },
            { key: 'closes', value: 'pass' },
          ],
        })
        .expect(400);
    } finally {
      await f.cleanup();
    }
  });

  it('checks permissions and the plan on every endpoint', async () => {
    const f = await fixture();
    const starter = await fixture('starter');
    try {
      const form = (await f.officerA.post(templates).send(formBody()).expect(201)).body;
      const ins = (await f.officerA.post(inspections).send({ templateId: form.id, locationId: f.site.id }).expect(201))
        .body;
      // A technician can carry out inspections but not design forms or schedule them.
      await f.techA.get(templates).expect(200);
      await f.techA
        .post(templates)
        .send(formBody({ name: 'X' }))
        .expect(403);
      await f.techA
        .put(`${templates}/${form.id}`)
        .send({ ...formBody(), version: 1 })
        .expect(403);
      await f.techA.delete(`${templates}/${form.id}`).expect(403);
      await f.techA.post(inspections).send({ templateId: form.id, locationId: f.site.id }).expect(403);
      await f.techA.post(`${inspections}/${ins.id}/cancel`).send({ version: ins.version }).expect(403);
      // A requester has none of it.
      for (const call of [
        f.requesterA.get(templates),
        f.requesterA.get(inspections),
        f.requesterA.get(`${inspections}/${ins.id}`),
        f.requesterA.put(`${inspections}/${ins.id}/answers`).send({ version: 1, answers: [] }),
        f.requesterA.post(`${inspections}/${ins.id}/complete`).send({ version: 1 }),
      ]) {
        expect((await call).status).toBe(403);
      }
      // Starter does not include inspections.
      await starter.adminA.get(templates).expect(403);
      await starter.adminA.get(inspections).expect(403);
    } finally {
      await f.cleanup();
      await starter.cleanup();
    }
  });

  it('keeps one organisation out of another on every endpoint', async () => {
    const f = await fixture();
    try {
      const form = (await f.officerA.post(templates).send(formBody()).expect(201)).body;
      const ins = (await f.officerA.post(inspections).send({ templateId: form.id, locationId: f.site.id }).expect(201))
        .body;
      expect((await f.outsiderA.get(templates).expect(200)).body).toEqual([]);
      expect((await f.outsiderA.get(inspections).expect(200)).body).toEqual([]);
      await f.outsiderA.get(`${inspections}/${ins.id}`).expect(404);
      await f.outsiderA
        .put(`${templates}/${form.id}`)
        .send({ ...formBody(), version: 1 })
        .expect(404);
      await f.outsiderA.delete(`${templates}/${form.id}`).expect(404);
      await f.outsiderA.post(inspections).send({ templateId: form.id, locationId: f.site.id }).expect(404);
      await f.outsiderA.put(`${inspections}/${ins.id}/answers`).send({ version: 1, answers: [] }).expect(404);
      await f.outsiderA.post(`${inspections}/${ins.id}/complete`).send({ version: 1 }).expect(404);
      await f.outsiderA.post(`${inspections}/${ins.id}/cancel`).send({ version: 1 }).expect(404);
    } finally {
      await f.cleanup();
    }
  });
});
