import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@fmstead/db';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = ownerDb();
const url = '/api/permits';

beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
  await owner.$disconnect();
});

type Agent = Awaited<ReturnType<typeof signIn>>['agent'];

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
  const place = async (agent: Agent, code: string) =>
    (
      await agent
        .post('/api/locations')
        .send({ code, name: `Site ${code}`, kind: 'site' })
        .expect(201)
    ).body.id as string;
  return {
    admin: admin!,
    manager: manager!,
    tech: tech!,
    auditor: auditor!,
    outsider: outsider!,
    siteId: await place(admin!, 'MAIN'),
    otherSiteId: await place(outsider!, 'OTHR'),
    cleanup: async () => {
      await mine.cleanup();
      await other.cleanup();
    },
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

const hours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();

const permit = (f: Fixture, overrides: Record<string, unknown> = {}) => ({
  type: 'working_at_height',
  title: 'Replace lamps in the warehouse',
  scope: 'Replace failed lamps using a podium step.',
  locationId: f.siteId,
  receiverName: 'Tom Price',
  controls: ['Podium step with guard rails', 'Area barriered off'],
  validFrom: hours(-1),
  validUntil: hours(5),
  ...overrides,
});

/** Request by the admin, approve by the manager, then issue by the admin. */
async function issued(f: Fixture, overrides: Record<string, unknown> = {}) {
  const made = (await f.admin.post(url).send(permit(f, overrides)).expect(201)).body;
  await f.manager.post(`${url}/${made.id}/approve`).send({}).expect(201);
  return (await f.admin.post(`${url}/${made.id}/issue`).send({}).expect(201)).body;
}

const isolation = (ref = 'LOTO-118') => ({ ref, description: 'Gas valve GV-B1-02', lockNumber: 'L-77' });

describe('permits to work', () => {
  it('goes from request to close, with two people at each hand-over', async () => {
    const f = await fixture();
    try {
      const made = (await f.admin.post(url).send(permit(f)).expect(201)).body;
      expect(made).toMatchObject({ status: 'requested', type: 'working_at_height', fireWatchMinutes: null });
      expect(made.number).toMatch(/^PTW-\d+$/);

      // Whoever asked can't approve; someone else can.
      await f.admin.post(`${url}/${made.id}/approve`).send({}).expect(409);
      await f.admin.post(`${url}/${made.id}/issue`).send({}).expect(409);
      expect((await f.manager.post(`${url}/${made.id}/approve`).send({}).expect(201)).body.status).toBe('approved');

      expect((await f.admin.post(`${url}/${made.id}/issue`).send({}).expect(201)).body.status).toBe('issued');
      // Whoever issued can't accept their own permit.
      await f.admin.post(`${url}/${made.id}/accept`).send({}).expect(409);
      expect((await f.manager.post(`${url}/${made.id}/accept`).send({}).expect(201)).body.status).toBe('accepted');

      await f.manager.post(`${url}/${made.id}/close`).send({}).expect(409);
      expect((await f.manager.post(`${url}/${made.id}/complete`).send({}).expect(201)).body.status).toBe('completed');
      const closed = (await f.manager.post(`${url}/${made.id}/close`).send({}).expect(201)).body;
      expect(closed).toMatchObject({ status: 'closed' });
      expect(closed.closedAt).toBeTruthy();

      const actions = (await owner.auditEvent.findMany({ where: { entityId: made.id } })).map((e) => e.action).sort();
      expect(actions).toEqual(
        ['permit.accept', 'permit.approve', 'permit.close', 'permit.complete', 'permit.issue', 'permit.request'].sort(),
      );
    } finally {
      await f.cleanup();
    }
  });

  it('keeps a hot works permit open until the fire watch is over', async () => {
    const f = await fixture();
    try {
      const made = await issued(f, { type: 'hot_works', fireWatchMinutes: 30 });
      expect(made.fireWatchMinutes).toBe(30);
      await f.manager.post(`${url}/${made.id}/accept`).send({}).expect(201);
      const done = (await f.manager.post(`${url}/${made.id}/complete`).send({}).expect(201)).body;
      expect(Date.parse(done.fireWatchEndsAt) - Date.parse(done.completedAt)).toBe(30 * 60_000);
      await f.manager.post(`${url}/${made.id}/close`).send({}).expect(409);
      // Once the watch has passed, the permit can close.
      await owner.permit.update({ where: { id: made.id }, data: { completedAt: new Date(Date.now() - 31 * 60_000) } });
      await f.manager.post(`${url}/${made.id}/close`).send({}).expect(201);

      const defaulted = (
        await f.admin
          .post(url)
          .send(permit(f, { type: 'hot_works' }))
          .expect(201)
      ).body;
      expect(defaulted.fireWatchMinutes).toBe(60);
      await f.admin
        .post(url)
        .send(permit(f, { fireWatchMinutes: 30 }))
        .expect(400);
    } finally {
      await f.cleanup();
    }
  });

  it('refuses a permit that clashes with another at the same place and time', async () => {
    const f = await fixture();
    try {
      const first = await issued(f);
      const second = (
        await f.admin
          .post(url)
          .send(permit(f, { type: 'roof_access' }))
          .expect(201)
      ).body;
      // The approver sees the clash on the requested permit itself.
      const requested = (await f.admin.get(`${url}/${second.id}`).expect(200)).body;
      expect(requested.conflicts.map((c: { id: string }) => c.id)).toEqual([first.id]);
      await f.manager.post(`${url}/${second.id}/approve`).send({}).expect(201);
      // Requested permits don't hold the place; approved and issued ones do.
      const clash = (await f.admin.get(`${url}/${second.id}/conflicts`).expect(200)).body.items;
      expect(clash.map((c: { id: string }) => c.id)).toEqual([first.id]);
      const refused = await f.admin.post(`${url}/${second.id}/issue`).send({}).expect(409);
      expect(refused.body.message).toContain(first.number);

      // A different place, or a window that doesn't overlap, is fine.
      await issued(f, { locationId: await roomIn(f), validFrom: hours(-1), validUntil: hours(2) });
      await f.admin.post(`${url}/${first.id}/suspend`).send({ note: 'Rain' }).expect(201);
      // A suspended permit still holds its place.
      await f.admin.post(`${url}/${second.id}/issue`).send({}).expect(409);
      await f.admin.post(`${url}/${first.id}/cancel`).send({ note: 'Postponed' }).expect(201);
      await f.admin.post(`${url}/${second.id}/issue`).send({}).expect(201);
    } finally {
      await f.cleanup();
    }
  });

  it('needs a RAMS that is approved and in date for a contractor, and suspends and resumes', async () => {
    const f = await fixture();
    try {
      const contractor = (
        await f.manager
          .post('/api/contractors')
          .send({
            name: 'Sparks Electrical Ltd',
            trades: ['Electrical'],
            coverage: [],
            contactName: 'Dan Rees',
            contactEmail: 'service@sparks.example',
            contactPhone: '0117 400 2200',
            paymentTermsDays: 30,
            requiredDocuments: [],
          })
          .expect(201)
      ).body;
      const made = (
        await f.admin
          .post(url)
          .send(permit(f, { contractorId: contractor.id }))
          .expect(201)
      ).body;
      await f.manager.post(`${url}/${made.id}/approve`).send({}).expect(201);
      await f.admin.post(`${url}/${made.id}/issue`).send({}).expect(409);

      // The first permit holds the place while it is approved, so cancel it before raising the next.
      await f.admin.post(`${url}/${made.id}/cancel`).send({ note: 'Replaced' }).expect(201);
      const rams = (
        await f.admin
          .post('/api/rams')
          .send({
            title: 'Lamp changing',
            activity: 'Replace lamps.',
            hazards: [{ hazard: 'Fall', risk: 'medium', controls: 'Podium step.' }],
            methodSteps: ['Set up', 'Replace'],
            validUntil: '2030-01-31',
          })
          .expect(201)
      ).body;
      // Linking a RAMS isn't possible once the permit exists, so raise a new permit that names it.
      const withRams = (
        await f.admin
          .post(url)
          .send(permit(f, { contractorId: contractor.id, ramsId: rams.id }))
          .expect(201)
      ).body;
      await f.manager.post(`${url}/${withRams.id}/approve`).send({}).expect(201);
      // A draft RAMS isn't approved.
      await f.admin.post(`${url}/${withRams.id}/issue`).send({}).expect(409);
      await f.admin.post(`/api/rams/${rams.id}/submit`).send({}).expect(201);
      await f.manager.post(`/api/rams/${rams.id}/decision`).send({ decision: 'approve' }).expect(201);
      await f.admin.post(`${url}/${withRams.id}/issue`).send({}).expect(201);
      await f.manager.post(`${url}/${withRams.id}/accept`).send({}).expect(201);

      // Suspend needs a reason; resume puts it back where it was.
      await f.manager.post(`${url}/${withRams.id}/suspend`).send({}).expect(400);
      const paused = (await f.manager.post(`${url}/${withRams.id}/suspend`).send({ note: 'Alarm' }).expect(201)).body;
      expect(paused).toMatchObject({ status: 'suspended', statusNote: 'Alarm' });
      await f.manager.post(`${url}/${withRams.id}/complete`).send({}).expect(409);
      expect((await f.manager.post(`${url}/${withRams.id}/resume`).send({}).expect(201)).body.status).toBe('accepted');
    } finally {
      await f.cleanup();
    }
  });

  it('records isolations, and holds the permit until they are applied and restored', async () => {
    const f = await fixture();
    try {
      const made = (
        await f.admin
          .post(url)
          .send(permit(f, { type: 'electrical_isolation' }))
          .expect(201)
      ).body;
      await f.manager.post(`${url}/${made.id}/approve`).send({}).expect(201);
      // An electrical isolation permit can't be issued without an isolation.
      await f.admin.post(`${url}/${made.id}/issue`).send({}).expect(409);
      const withOne = (await f.admin.post(`${url}/${made.id}/isolations`).send(isolation()).expect(201)).body;
      expect(withOne.isolations).toMatchObject([{ ref: 'LOTO-118', state: 'planned', lockNumber: 'L-77' }]);
      await f.admin.post(`${url}/${made.id}/isolations`).send(isolation('loto-118')).expect(409);
      const id = withOne.isolations[0].id;

      await f.admin.post(`${url}/${made.id}/issue`).send({}).expect(201);
      // The planned isolation has to be applied before the receiver accepts.
      await f.manager.post(`${url}/${made.id}/accept`).send({}).expect(409);
      await f.manager.post(`${url}/${made.id}/isolations/${id}/restore`).send({}).expect(409);
      const applied = (await f.manager.post(`${url}/${made.id}/isolations/${id}/apply`).send({}).expect(201)).body;
      expect(applied.isolations[0]).toMatchObject({ state: 'isolated' });
      await f.manager.post(`${url}/${made.id}/isolations/${id}/apply`).send({}).expect(409);
      await f.manager.post(`${url}/${made.id}/cancel`).send({ note: 'No' }).expect(409);
      await f.manager.post(`${url}/${made.id}/accept`).send({}).expect(201);
      await f.manager.post(`${url}/${made.id}/complete`).send({}).expect(201);

      // It can't close while the isolation is still on.
      await f.manager.post(`${url}/${made.id}/close`).send({}).expect(409);
      await f.manager.post(`${url}/${made.id}/isolations`).send(isolation('LOTO-119')).expect(409);
      const restored = (await f.manager.post(`${url}/${made.id}/isolations/${id}/restore`).send({}).expect(201)).body;
      expect(restored.isolations[0].state).toBe('restored');
      await f.manager.post(`${url}/${made.id}/close`).send({}).expect(201);

      const actions = (await owner.auditEvent.findMany({ where: { entityId: made.id } })).map((e) => e.action);
      expect(actions).toEqual(
        expect.arrayContaining(['permit.isolation_add', 'permit.isolation_apply', 'permit.isolation_restore']),
      );
    } finally {
      await f.cleanup();
    }
  });

  it('refuses bad dates, unknown links and times that have run out', async () => {
    const f = await fixture();
    try {
      await f.admin
        .post(url)
        .send(permit(f, { validFrom: hours(-5), validUntil: hours(-2) }))
        .expect(422);
      await f.admin
        .post(url)
        .send(permit(f, { validFrom: hours(5), validUntil: hours(1) }))
        .expect(400);
      await f.admin
        .post(url)
        .send(permit(f, { validFrom: hours(0), validUntil: hours(30) }))
        .expect(400);
      await f.admin
        .post(url)
        .send(permit(f, { controls: [] }))
        .expect(400);
      await f.admin
        .post(url)
        .send(permit(f, { type: 'welding' }))
        .expect(400);
      await f.admin
        .post(url)
        .send(permit(f, { locationId: '00000000-0000-4000-8000-000000000000' }))
        .expect(422);
      await f.admin
        .post(url)
        .send(permit(f, { workOrderId: '00000000-0000-4000-8000-000000000000' }))
        .expect(422);
      await f.admin.get(`${url}/not-an-id`).expect(400);
      await f.admin.get(`${url}/00000000-0000-4000-8000-000000000000`).expect(404);

      // A permit that has not started can't be accepted, and one that has run out can't be issued.
      const later = await issued(f, { validFrom: hours(1), validUntil: hours(3) });
      await f.manager.post(`${url}/${later.id}/accept`).send({}).expect(409);
      const lapsing = (
        await f.admin
          .post(url)
          .send(permit(f, { locationId: await roomIn(f) }))
          .expect(201)
      ).body;
      await f.manager.post(`${url}/${lapsing.id}/approve`).send({}).expect(201);
      await owner.permit.update({ where: { id: lapsing.id }, data: { validUntil: new Date(Date.now() - 60_000) } });
      await f.admin.post(`${url}/${lapsing.id}/issue`).send({}).expect(409);
    } finally {
      await f.cleanup();
    }
  });

  it('flags a live permit whose time has run out', async () => {
    const f = await fixture();
    try {
      const made = await issued(f);
      expect(made.expired).toBe(false);
      await owner.permit.update({ where: { id: made.id }, data: { validUntil: new Date(Date.now() - 60_000) } });
      const listed = (await f.admin.get(url).expect(200)).body.items;
      expect(listed[0]).toMatchObject({ id: made.id, expired: true });
    } finally {
      await f.cleanup();
    }
  });

  it('lists only the permits linked to a work order when asked', async () => {
    const f = await fixture();
    try {
      await f.admin.post(url).send(permit(f)).expect(201);
      const none = '00000000-0000-4000-8000-000000000000';
      expect((await f.admin.get(`${url}?workOrderId=${none}`).expect(200)).body.items).toEqual([]);
      expect((await f.admin.get(url).expect(200)).body.items).toHaveLength(1);
      await f.admin.get(`${url}?workOrderId=not-an-id`).expect(400);
    } finally {
      await f.cleanup();
    }
  });

  it('is limited by permission and plan, and each organisation sees only its own', async () => {
    const f = await fixture();
    const starter = await fixture('starter');
    try {
      const made = (await f.admin.post(url).send(permit(f)).expect(201)).body;
      await f.auditor.get(url).expect(200);
      await f.auditor.get(`${url}/${made.id}`).expect(200);
      await f.auditor.get(`${url}/${made.id}/conflicts`).expect(200);
      await f.auditor.post(url).send(permit(f)).expect(403);
      await f.auditor.post(`${url}/${made.id}/approve`).send({}).expect(403);
      await f.tech.get(url).expect(403);
      await f.tech.post(url).send(permit(f)).expect(403);
      await f.tech.post(`${url}/${made.id}/isolations`).send(isolation()).expect(403);

      // Another organisation: not found, never forbidden, and nothing leaks into its list.
      expect((await f.outsider.get(url).expect(200)).body.items).toEqual([]);
      await f.outsider.get(`${url}/${made.id}`).expect(404);
      await f.outsider.get(`${url}/${made.id}/conflicts`).expect(404);
      for (const action of ['approve', 'issue', 'accept', 'complete', 'close', 'resume']) {
        await f.outsider.post(`${url}/${made.id}/${action}`).send({}).expect(404);
      }
      await f.outsider.post(`${url}/${made.id}/suspend`).send({ note: 'x' }).expect(404);
      await f.outsider.post(`${url}/${made.id}/cancel`).send({ note: 'x' }).expect(404);
      await f.outsider.post(`${url}/${made.id}/isolations`).send(isolation()).expect(404);
      await f.outsider
        .post(`${url}/${made.id}/isolations/00000000-0000-4000-8000-000000000000/apply`)
        .send({})
        .expect(404);
      await f.outsider
        .post(`${url}/${made.id}/isolations/00000000-0000-4000-8000-000000000000/restore`)
        .send({})
        .expect(404);
      // A place from another organisation can't be used.
      await f.admin
        .post(url)
        .send(permit(f, { locationId: f.otherSiteId }))
        .expect(422);

      await starter.admin.get(url).expect(403);
      await starter.admin.post(url).send(permit(starter)).expect(403);
    } finally {
      await f.cleanup();
      await starter.cleanup();
    }
  });
});

/** A second place, so permits that don't clash can be raised. */
async function roomIn(f: Fixture) {
  const code = `R${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  return (
    await f.admin
      .post('/api/locations')
      .send({ code, name: `Room ${code}`, kind: 'site' })
      .expect(201)
  ).body.id as string;
}
