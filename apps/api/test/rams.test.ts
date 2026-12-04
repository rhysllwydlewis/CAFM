import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@fmstead/db';
import { createTestAccount, createTestTenant, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const url = '/api/rams';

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
  const accounts = {
    admin: await createTestAccount(db, [mine.tenant.id], undefined, 'super_user'),
    manager: await createTestAccount(db, [mine.tenant.id], undefined, 'fm_manager'),
    tech: await createTestAccount(db, [mine.tenant.id], undefined, 'technician'),
    auditor: await createTestAccount(db, [mine.tenant.id], undefined, 'auditor'),
    outsider: await createTestAccount(db, [other.tenant.id], undefined, 'super_user'),
  };
  const logIn = async ({ email, password }: { email: string; password: string }) =>
    (await signIn(app, email, password)).agent;
  const [admin, manager, tech, auditor, outsider] = await Promise.all(Object.values(accounts).map(logIn));
  return {
    admin: admin!,
    manager: manager!,
    tech: tech!,
    auditor: auditor!,
    outsider: outsider!,
    cleanup: async () => {
      await mine.cleanup();
      await other.cleanup();
    },
  };
}

const content = (overrides: Record<string, unknown> = {}) => ({
  title: 'Changing lamps at height',
  activity: 'Replace failed lamps in the warehouse using a podium step.',
  hazards: [{ hazard: 'Fall from height', risk: 'medium', controls: 'Podium step with guard rails.' }],
  methodSteps: ['Isolate the circuit', 'Set up the podium step', 'Replace the lamp'],
  ppe: ['Hard hat', 'Safety boots'],
  validUntil: '2030-01-31',
  ...overrides,
});

describe('RAMS', () => {
  it('is written, submitted, approved by someone else, and kept as versions', async () => {
    const f = await fixture();
    try {
      const made = (await f.admin.post(url).send(content()).expect(201)).body;
      expect(made).toMatchObject({ status: 'draft', latestVersion: 1, approvedVersion: null });
      expect(made.number).toMatch(/^RAMS-\d+$/);
      expect(made.versions).toHaveLength(1);

      const edited = (
        await f.admin
          .put(`${url}/${made.id}/draft`)
          .send(content({ ppe: ['Gloves'] }))
          .expect(200)
      ).body;
      expect(edited.versions[0].ppe).toEqual(['Gloves']);

      await f.admin.post(`${url}/${made.id}/submit`).send({}).expect(201);
      // Submitted: no more edits, and the submitter can't approve their own.
      await f.admin.put(`${url}/${made.id}/draft`).send(content()).expect(409);
      await f.admin.post(`${url}/${made.id}/decision`).send({ decision: 'approve' }).expect(409);
      // A rejection needs a reason.
      await f.manager.post(`${url}/${made.id}/decision`).send({ decision: 'reject' }).expect(400);
      const sentBack = (
        await f.manager.post(`${url}/${made.id}/decision`).send({ decision: 'reject', note: 'Name the lamp type.' })
      ).body;
      expect(sentBack).toMatchObject({ status: 'rejected', approvedVersion: null });
      expect(sentBack.versions[0]).toMatchObject({ status: 'rejected', decisionNote: 'Name the lamp type.' });

      // A new version copies the last one, is submitted again and is approved.
      const second = (await f.admin.post(`${url}/${made.id}/versions`).send({}).expect(201)).body;
      expect(second).toMatchObject({ status: 'draft', latestVersion: 2 });
      await f.admin.post(`${url}/${made.id}/versions`).send({}).expect(409);
      await f.admin.post(`${url}/${made.id}/submit`).send({}).expect(201);
      const approved = (await f.manager.post(`${url}/${made.id}/decision`).send({ decision: 'approve' }).expect(201))
        .body;
      expect(approved).toMatchObject({ status: 'approved', approvedVersion: 2, approvedUntil: '2030-01-31' });

      // While a third version is drafted, version 2 stays the approved one.
      await f.admin.post(`${url}/${made.id}/versions`).send({}).expect(201);
      await f.admin
        .put(`${url}/${made.id}/draft`)
        .send({ ...content(), title: 'Renamed after approval' })
        .expect(409);
      await f.admin.post(`${url}/${made.id}/submit`).send({}).expect(201);
      const third = (
        await f.manager.post(`${url}/${made.id}/decision`).send({ decision: 'reject', note: 'Needs a rescue plan.' })
      ).body;
      expect(third).toMatchObject({ status: 'approved', approvedVersion: 2, latestVersion: 3 });
      await f.admin.post(`${url}/${made.id}/versions`).send({}).expect(201);
      await f.admin.post(`${url}/${made.id}/submit`).send({}).expect(201);
      const fourth = (await f.manager.post(`${url}/${made.id}/decision`).send({ decision: 'approve' })).body;
      expect(fourth.approvedVersion).toBe(4);
      expect(fourth.versions.map((v: { status: string }) => v.status)).toEqual([
        'approved',
        'rejected',
        'superseded',
        'rejected',
      ]);

      const listed = (await f.manager.get(`${url}?status=approved&q=lamps`).expect(200)).body.items;
      expect(listed.map((r: { id: string }) => r.id)).toEqual([made.id]);
      // The title belongs to the RAMS, not the version, so it is fixed once something is approved.
      await f.admin.post(`${url}/${made.id}/versions`).send({}).expect(201);
      await f.admin
        .put(`${url}/${made.id}/draft`)
        .send(content({ title: 'Another title' }))
        .expect(409);
      await f.admin.put(`${url}/${made.id}/draft`).send(content()).expect(200);
      const retired = (await f.manager.post(`${url}/${made.id}/retire`).send({}).expect(201)).body;
      expect(retired.status).toBe('retired');
      await f.admin.post(`${url}/${made.id}/versions`).send({}).expect(409);
      // Retired stays retired: no edit, submit or decision brings it back.
      await f.admin.put(`${url}/${made.id}/draft`).send(content()).expect(409);
      await f.admin.post(`${url}/${made.id}/submit`).send({}).expect(409);
      await f.manager.post(`${url}/${made.id}/decision`).send({ decision: 'approve' }).expect(409);
      expect((await f.manager.get(`${url}/${made.id}`).expect(200)).body.status).toBe('retired');
    } finally {
      await f.cleanup();
    }
  });

  it('checks what is sent', async () => {
    const f = await fixture();
    try {
      await f.admin
        .post(url)
        .send(content({ hazards: [] }))
        .expect(400);
      await f.admin
        .post(url)
        .send(content({ methodSteps: [' '] }))
        .expect(400);
      await f.admin
        .post(url)
        .send(content({ validUntil: '31/01/2030' }))
        .expect(400);
      await f.admin
        .post(url)
        .send(content({ validUntil: '2030-02-31' }))
        .expect(400);
      await f.admin
        .post(url)
        .send(content({ contractorId: '00000000-0000-4000-8000-000000000000' }))
        .expect(422);
      await f.admin.get(`${url}/not-an-id`).expect(400);
      await f.admin.get(`${url}/00000000-0000-4000-8000-000000000000`).expect(404);
    } finally {
      await f.cleanup();
    }
  });

  it('is limited by permission and plan, and each organisation sees only its own', async () => {
    const f = await fixture();
    const starter = await fixture('starter');
    try {
      const made = (await f.admin.post(url).send(content()).expect(201)).body;
      // The auditor reads but can't write; the technician has no access at all.
      await f.auditor.get(url).expect(200);
      await f.auditor.get(`${url}/${made.id}`).expect(200);
      await f.auditor.post(url).send(content()).expect(403);
      await f.auditor.post(`${url}/${made.id}/submit`).send({}).expect(403);
      await f.tech.get(url).expect(403);
      await f.tech.post(url).send(content()).expect(403);
      // Writing a RAMS doesn't let the author decide it: that is its own permission.
      await f.admin.post(`${url}/${made.id}/submit`).send({}).expect(201);
      await f.auditor.post(`${url}/${made.id}/decision`).send({ decision: 'approve' }).expect(403);
      await f.tech.post(`${url}/${made.id}/retire`).send({}).expect(403);

      // Another organisation: not found, never forbidden, and nothing leaks into its list.
      expect((await f.outsider.get(url).expect(200)).body.items).toEqual([]);
      await f.outsider.get(`${url}/${made.id}`).expect(404);
      await f.outsider.put(`${url}/${made.id}/draft`).send(content()).expect(404);
      await f.outsider.post(`${url}/${made.id}/versions`).send({}).expect(404);
      await f.outsider.post(`${url}/${made.id}/submit`).send({}).expect(404);
      await f.outsider.post(`${url}/${made.id}/decision`).send({ decision: 'approve' }).expect(404);
      await f.outsider.post(`${url}/${made.id}/retire`).send({}).expect(404);

      // A plan without health and safety has no RAMS.
      await starter.admin.get(url).expect(403);
      await starter.admin.post(url).send(content()).expect(403);
    } finally {
      await f.cleanup();
      await starter.cleanup();
    }
  });
});
