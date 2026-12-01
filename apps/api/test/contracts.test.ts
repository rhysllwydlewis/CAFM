import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { addDays, localDate } from '@fmstead/shared';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const today = localDate(new Date(), 'Europe/London');
const contracts = '/api/contracts';
const jobs = '/api/work-orders';
const helpdesk = '/api/helpdesk';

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
    finance: await createTestAccount(db, [mine.tenant.id], undefined, 'finance'),
    desk: await createTestAccount(db, [mine.tenant.id], undefined, 'helpdesk'),
    tech: await createTestAccount(db, [mine.tenant.id], undefined, 'technician'),
    reporter: await createTestAccount(db, [mine.tenant.id], undefined, 'requester'),
    limited: await createTestAccount(db, [mine.tenant.id], undefined, 'fm_manager'),
    outsider: await createTestAccount(db, [other.tenant.id], undefined, 'super_user'),
  };
  await withTenant(db, mine.tenant.id, (tx) =>
    tx.membership.updateMany({ where: { id: accounts.limited.memberships[0]! }, data: { locationScoped: true } }),
  );
  const logIn = async ({ email, password }: { email: string; password: string }) =>
    (await signIn(app, email, password)).agent;
  const [admin, manager, finance, desk, tech, reporter, limited, outsider] = await Promise.all(
    Object.values(accounts).map(logIn),
  );
  const site = (await admin!.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201))
    .body;
  const building = (
    await admin!
      .post('/api/locations')
      .send({ code: 'BLK-A', name: 'Block A', kind: 'building', parentId: site.id })
      .expect(201)
  ).body;
  const annex = (await admin!.post('/api/locations').send({ code: 'ANNEX', name: 'Annex', kind: 'site' }).expect(201))
    .body;
  const theirSite = (
    await outsider!.post('/api/locations').send({ code: 'THEIRS', name: 'Their site', kind: 'site' }).expect(201)
  ).body;
  const requestType = (
    await admin!
      .post(helpdesk + '/settings/types')
      .send({ name: 'Water leak', category: 'Plumbing', problemCode: 'Leak' })
      .expect(201)
  ).body;
  const cleanup = async () => {
    await mine.cleanup();
    await other.cleanup();
  };
  return {
    tenant: mine.tenant,
    admin: admin!,
    manager: manager!,
    finance: finance!,
    desk: desk!,
    tech: tech!,
    reporter: reporter!,
    limited: limited!,
    outsider: outsider!,
    accounts,
    site,
    building,
    annex,
    theirSite,
    requestType,
    cleanup,
  };
}

const body = (overrides: Record<string, unknown> = {}) => ({
  name: 'Total FM',
  kind: 'client',
  counterparty: 'Riverside Academy Trust',
  status: 'active',
  startsOn: addDays(today, -100),
  endsOn: addDays(today, 800),
  annualValueMinor: 68_400_000,
  noticeDays: 90,
  ...overrides,
});

const level = (priority: number, overrides: Record<string, unknown> = {}) => ({
  priority,
  respondMinutes: 10,
  attendMinutes: 30,
  fixMinutes: 90,
  businessHours: false,
  ...overrides,
});

type Agent = Awaited<ReturnType<typeof fixture>>['admin'];
async function covered(
  agent: Agent,
  locationIds: string[],
  overrides: Record<string, unknown> = {},
  rows: Record<string, unknown>[] = [level(1), level(2), level(3)],
) {
  const made = (await agent.post(contracts).send(body(overrides)).expect(201)).body;
  const withLevels = (
    await agent.put(`${contracts}/${made.id}/service-levels`).send({ version: made.version, rows }).expect(200)
  ).body;
  return (
    await agent.put(`${contracts}/${made.id}/locations`).send({ version: withLevels.version, locationIds }).expect(200)
  ).body;
}

const raise = async (agent: Agent, locationId: string, overrides: Record<string, unknown> = {}) =>
  (
    await agent
      .post(jobs)
      .send({
        submissionId: randomUUID(),
        title: 'Replace pump seal',
        description: 'Pump in the plant room is weeping.',
        locationId,
        impact: 1,
        urgency: 1,
        ...overrides,
      })
      .expect(201)
  ).body;
const minutesFromRaising = (job: { createdAt: string }, due: string) =>
  (new Date(due).getTime() - new Date(job.createdAt).getTime()) / 60_000;

describe('the contract register', () => {
  it('records a contract with a number, works out where it stands and keeps an audit trail', async () => {
    const f = await fixture();
    try {
      const made = (
        await f.manager
          .post(contracts)
          .send(body({ reference: 'TFM-2025' }))
          .expect(201)
      ).body;
      expect(made).toMatchObject({
        name: 'Total FM',
        kind: 'client',
        status: 'active',
        state: 'active',
        monthlyFeeMinor: 5_700_000,
        version: 1,
        locations: [],
        slas: [],
        fileCount: 0,
      });
      expect(made.number).toMatch(/^CON-\d{4}$/);
      const second = (
        await f.manager
          .post(contracts)
          .send(body({ name: 'Lifts', kind: 'supplier' }))
          .expect(201)
      ).body;
      expect(second.number).not.toBe(made.number);

      const list = (await f.manager.get(contracts).expect(200)).body.items;
      expect(list.map(({ name }: { name: string }) => name)).toEqual(['Lifts', 'Total FM']);
      expect(
        (await f.manager.get(contracts + '?kind=supplier').expect(200)).body.items.map(
          ({ name }: { name: string }) => name,
        ),
      ).toEqual(['Lifts']);
      expect((await f.manager.get(contracts + '?q=riverside').expect(200)).body.items).toHaveLength(2);
      expect((await f.manager.get(contracts + '?state=expired').expect(200)).body.items).toEqual([]);

      const events = await withTenant(db, f.tenant.id, (tx) =>
        tx.auditEvent.findMany({ where: { tenantId: f.tenant.id, entityType: 'contract' } }),
      );
      expect(events.map((event) => event.action)).toEqual(expect.arrayContaining(['contract.create']));
    } finally {
      await f.cleanup();
    }
  });

  it('shows a contract that has run out as ended, and one not started as such', async () => {
    const f = await fixture();
    try {
      const past = (
        await f.manager
          .post(contracts)
          .send(body({ name: 'Old', startsOn: addDays(today, -400), endsOn: addDays(today, -10) }))
          .expect(201)
      ).body;
      const future = (
        await f.manager
          .post(contracts)
          .send(body({ name: 'Next', startsOn: addDays(today, 30), endsOn: null }))
          .expect(201)
      ).body;
      const ending = (
        await f.manager
          .post(contracts)
          .send(body({ name: 'Soon', endsOn: addDays(today, 40) }))
          .expect(201)
      ).body;
      expect([past.state, future.state, ending.state]).toEqual(['expired', 'upcoming', 'ending']);
    } finally {
      await f.cleanup();
    }
  });

  it('refuses what does not hold together', async () => {
    const f = await fixture();
    try {
      const post = (overrides: Record<string, unknown>) => f.manager.post(contracts).send(body(overrides));
      await post({ endsOn: addDays(today, -200) }).expect(400);
      await post({ breakOn: addDays(today, 900) }).expect(400);
      await post({ endsOn: null, autoRenews: true }).expect(400);
      await post({ annualValueMinor: 12.5 }).expect(400);
      await post({ kind: 'partner' }).expect(400);
      await post({ tenantId: randomUUID() }).expect(400);
      await post({ status: 'terminated' }).expect(422);
      // The person who looks after it has to be in this organisation.
      await post({ ownerId: randomUUID() }).expect(422);
      await post({ ownerId: f.accounts.manager.memberships[0] }).expect(201);
    } finally {
      await f.cleanup();
    }
  });

  it('moves from draft to active to terminated and never back', async () => {
    const f = await fixture();
    try {
      const draft = (
        await f.manager
          .post(contracts)
          .send(body({ status: 'draft', kind: 'supplier' }))
          .expect(201)
      ).body;
      expect(draft.state).toBe('draft');
      const put = (id: string, version: number, overrides: Record<string, unknown>) =>
        f.manager.put(`${contracts}/${id}`).send({ ...body(), version, ...overrides });
      // The kind can still be corrected while it is a draft.
      const active = (await put(draft.id, 1, { status: 'active', kind: 'client' }).expect(200)).body;
      expect(active).toMatchObject({ status: 'active', kind: 'client', version: 2 });
      await put(draft.id, 2, { status: 'draft' }).expect(422);
      await put(draft.id, 2, { kind: 'supplier' }).expect(422);
      // An edit from a stale copy is turned away.
      await put(draft.id, 1, { name: 'Renamed' }).expect(409);
      const ended = (await put(draft.id, 2, { status: 'terminated' }).expect(200)).body;
      expect(ended.state).toBe('terminated');
      await put(draft.id, 3, { status: 'active' }).expect(422);
      await f.manager.put(`${contracts}/${draft.id}/locations`).send({ version: 3, locationIds: [] }).expect(422);
      const actions = (
        await withTenant(db, f.tenant.id, (tx) =>
          tx.auditEvent.findMany({
            where: { tenantId: f.tenant.id, entityId: draft.id },
            orderBy: { createdAt: 'asc' },
          }),
        )
      ).map((event) => event.action);
      expect(actions).toEqual(['contract.create', 'contract.active', 'contract.terminated']);
    } finally {
      await f.cleanup();
    }
  });

  it('sets service levels per priority, each priority once and in a sensible order', async () => {
    const f = await fixture();
    try {
      const made = (await f.manager.post(contracts).send(body()).expect(201)).body;
      const url = `${contracts}/${made.id}/service-levels`;
      await f.manager
        .put(url)
        .send({ version: 1, rows: [level(1), level(1)] })
        .expect(400);
      await f.manager
        .put(url)
        .send({ version: 1, rows: [level(1, { attendMinutes: 5 })] })
        .expect(400);
      await f.manager
        .put(url)
        .send({ version: 1, rows: [level(5)] })
        .expect(400);
      const saved = (
        await f.manager
          .put(url)
          .send({ version: 1, rows: [level(2), level(1)] })
          .expect(200)
      ).body;
      expect(saved.slas.map(({ priority }: { priority: number }) => priority)).toEqual([1, 2]);
      await f.manager.put(url).send({ version: 1, rows: [] }).expect(409);
      const cleared = (await f.manager.put(url).send({ version: saved.version, rows: [] }).expect(200)).body;
      expect(cleared.slas).toEqual([]);
    } finally {
      await f.cleanup();
    }
  });

  it('covers places in this organisation only', async () => {
    const f = await fixture();
    try {
      const made = (await f.manager.post(contracts).send(body()).expect(201)).body;
      const url = `${contracts}/${made.id}/locations`;
      await f.manager
        .put(url)
        .send({ version: 1, locationIds: [f.theirSite.id] })
        .expect(422);
      await f.manager
        .put(url)
        .send({ version: 1, locationIds: [f.site.id, f.site.id] })
        .expect(400);
      const saved = (
        await f.manager
          .put(url)
          .send({ version: 1, locationIds: [f.site.id, f.annex.id] })
          .expect(200)
      ).body;
      expect(saved.locations.map(({ name }: { name: string }) => name)).toEqual(['Annex', 'Main site']);
      expect(
        (await f.manager.get(contracts).expect(200)).body.items.find(({ id }: { id: string }) => id === made.id)
          .locationCount,
      ).toBe(2);
    } finally {
      await f.cleanup();
    }
  });

  it('records what changed when service levels and places are set', async () => {
    const f = await fixture();
    try {
      const made = (await f.manager.post(contracts).send(body()).expect(201)).body;
      const first = (
        await f.manager
          .put(`${contracts}/${made.id}/service-levels`)
          .send({ version: made.version, rows: [level(1, { fixMinutes: 120 })] })
          .expect(200)
      ).body;
      const second = (
        await f.manager
          .put(`${contracts}/${made.id}/service-levels`)
          .send({ version: first.version, rows: [level(1, { fixMinutes: 90 })] })
          .expect(200)
      ).body;
      const placed = (
        await f.manager
          .put(`${contracts}/${made.id}/locations`)
          .send({ version: second.version, locationIds: [f.site.id, f.annex.id] })
          .expect(200)
      ).body;
      await f.manager
        .put(`${contracts}/${made.id}/locations`)
        .send({ version: placed.version, locationIds: [f.annex.id] })
        .expect(200);
      const events = await withTenant(db, f.tenant.id, (tx) =>
        tx.auditEvent.findMany({
          where: { tenantId: f.tenant.id, entityId: made.id },
          orderBy: { createdAt: 'asc' },
        }),
      );
      const changes = (action: string) =>
        events.filter((event) => event.action === action).map((event) => event.changes as Record<string, unknown>);
      const [setFirst, setSecond] = changes('contract.service_levels');
      expect(setFirst).toMatchObject({ before: [], after: [{ priority: 1, fixMinutes: 120 }] });
      expect(setSecond).toMatchObject({
        before: [{ priority: 1, fixMinutes: 120 }],
        after: [{ priority: 1, fixMinutes: 90 }],
      });
      const [added, removed] = changes('contract.locations');
      expect(new Set(added!.added as string[])).toEqual(new Set([f.site.id, f.annex.id]));
      expect(added!.removed).toEqual([]);
      expect(removed).toEqual({ added: [], removed: [f.site.id] });
    } finally {
      await f.cleanup();
    }
  });

  it('keeps dates to watch, and lists them across contracts, nearest first', async () => {
    const f = await fixture();
    try {
      const made = (
        await f.manager
          .post(contracts)
          .send(body({ endsOn: addDays(today, 200), breakOn: addDays(today, 60) }))
          .expect(201)
      ).body;
      expect(made.criticalDates.map(({ kind }: { kind: string }) => kind)).toEqual([
        'break_notice',
        'break',
        'notice',
        'end',
      ]);
      const dated = (
        await f.manager
          .post(`${contracts}/${made.id}/dates`)
          .send({ label: 'Price review', on: addDays(today, 20) })
          .expect(201)
      ).body;
      expect(dated.criticalDates[0]).toMatchObject({ kind: 'break_notice', daysLeft: -30 });
      const own = dated.dates[0];
      await f.manager.post(`${contracts}/${made.id}/dates`).send({ label: '', on: today }).expect(400);
      await f.manager.post(`${contracts}/${made.id}/dates`).send({ label: 'Bad', on: '2026-02-30' }).expect(400);

      const upcoming = (await f.manager.get(contracts + '/critical-dates?days=100').expect(200)).body.items;
      expect(upcoming.map(({ label }: { label: string }) => label)).toEqual([
        'Last day to give notice of the break',
        'Price review',
        'Break date',
      ]);
      expect(upcoming[0]).toMatchObject({ contractName: 'Total FM', contractNumber: made.number });

      const done = (
        await f.manager
          .put(`${contracts}/${made.id}/dates/${own.id}`)
          .send({ label: 'Price review', on: own.on, done: true })
          .expect(200)
      ).body;
      expect(done.criticalDates.some(({ label }: { label: string }) => label === 'Price review')).toBe(false);
      const removed = (await f.manager.delete(`${contracts}/${made.id}/dates/${own.id}`).expect(200)).body;
      expect(removed.dates).toEqual([]);
      await f.manager.delete(`${contracts}/${made.id}/dates/${randomUUID()}`).expect(404);
    } finally {
      await f.cleanup();
    }
  });

  it('keeps the signed copy and other documents with the contract', async () => {
    const f = await fixture();
    try {
      const made = (await f.manager.post(contracts).send(body()).expect(201)).body;
      const url = `${contracts}/${made.id}/attachments`;
      const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
      const uploaded = (
        await f.manager
          .put(url)
          .attach('file', pdf, { filename: 'signed-contract.pdf', contentType: 'application/pdf' })
          .expect(200)
      ).body;
      expect(uploaded).toMatchObject({ filename: 'signed-contract.pdf', mediaType: 'application/pdf' });
      expect((await f.manager.get(url).expect(200)).body).toHaveLength(1);
      expect((await f.manager.get(url + '/' + uploaded.id).expect(200)).body.length ?? 1).toBeGreaterThan(0);
      expect((await f.manager.get(`${contracts}/${made.id}`).expect(200)).body.fileCount).toBe(1);
      // Finance can read it but not change it, and nobody outside the organisation can see it.
      await f.finance.get(url).expect(200);
      await f.finance.put(url).attach('file', pdf, { filename: 'x.pdf', contentType: 'application/pdf' }).expect(403);
      await f.outsider.get(url).expect(404);
      await f.outsider.get(url + '/' + uploaded.id).expect(404);
      await f.finance.delete(url + '/' + uploaded.id).expect(403);
      await f.manager.delete(url + '/' + uploaded.id).expect(200);
      expect((await f.manager.get(url).expect(200)).body).toEqual([]);
    } finally {
      await f.cleanup();
    }
  });
});

describe('who can see and change contracts', () => {
  it('needs the permission, the plan and a view of every site, and never crosses organisations', async () => {
    const f = await fixture();
    const starter = await fixture('starter');
    try {
      const made = (await f.manager.post(contracts).send(body()).expect(201)).body;
      for (const agent of [f.tech, f.reporter]) {
        await agent.get(contracts).expect(403);
        await agent.get(`${contracts}/${made.id}`).expect(403);
        await agent.post(contracts).send(body()).expect(403);
      }
      // Finance can read, and cannot change anything.
      await f.finance.get(`${contracts}/${made.id}`).expect(200);
      await f.finance.post(contracts).send(body()).expect(403);
      await f.finance
        .put(`${contracts}/${made.id}`)
        .send({ ...body(), version: 1 })
        .expect(403);
      await f.finance.put(`${contracts}/${made.id}/service-levels`).send({ version: 1, rows: [] }).expect(403);
      // A plan without contracts gets nothing, even as a Super User.
      await starter.admin.get(contracts).expect(403);
      await starter.admin.post(contracts).send(body()).expect(403);
      // Someone limited to some sites would see contracts covering places they cannot.
      await f.limited.get(contracts).expect(403);
      await f.limited.post(contracts).send(body()).expect(403);
      // Another organisation's contract is not found, and its places cannot be put on this one.
      await f.outsider.get(`${contracts}/${made.id}`).expect(404);
      await f.outsider
        .put(`${contracts}/${made.id}`)
        .send({ ...body(), version: 1 })
        .expect(404);
      await f.outsider.put(`${contracts}/${made.id}/locations`).send({ version: 1, locationIds: [] }).expect(404);
      expect((await f.outsider.get(contracts).expect(200)).body.items).toEqual([]);
    } finally {
      await f.cleanup();
      await starter.cleanup();
    }
  });
});

describe('contract service levels on jobs', () => {
  it('sets a job’s targets from the contract that covers its place, and says which', async () => {
    const f = await fixture();
    try {
      const contract = await covered(f.manager, [f.site.id]);
      const inside = await raise(f.manager, f.site.id);
      expect(minutesFromRaising(inside, inside.responseDueAt)).toBeCloseTo(10, 0);
      expect(minutesFromRaising(inside, inside.attendDueAt)).toBeCloseTo(30, 0);
      expect(minutesFromRaising(inside, inside.fixDueAt)).toBeCloseTo(90, 0);
      // A place inside the covered one is covered too.
      const deeper = await raise(f.manager, f.building.id);
      expect(minutesFromRaising(deeper, deeper.fixDueAt)).toBeCloseTo(90, 0);
      // A place the contract does not cover keeps the organisation's own matrix (P1: four hours).
      const outside = await raise(f.manager, f.annex.id);
      expect(minutesFromRaising(outside, outside.fixDueAt)).toBeCloseTo(240, 0);

      const detail = (await f.manager.get(`${jobs}/${inside.id}`).expect(200)).body;
      expect(detail.contract).toMatchObject({ id: contract.id, number: contract.number, name: 'Total FM' });
      expect((await f.manager.get(`${jobs}/${outside.id}`).expect(200)).body.contract).toBeNull();
      // People who can see the job but not contracts are not told which one.
      expect((await f.desk.get(`${jobs}/${inside.id}`).expect(200)).body.contract).toBeNull();
    } finally {
      await f.cleanup();
    }
  });

  it('does not name the contract to someone the contracts screens would refuse', async () => {
    const f = await fixture();
    try {
      await covered(f.manager, [f.site.id]);
      const job = await raise(f.manager, f.site.id);
      // A manager limited to some sites can see the job, but contracts are for people who see every site.
      await f.admin
        .put('/api/locations/access/' + f.accounts.limited.memberships[0])
        .send({ locationIds: [f.site.id] })
        .expect(200);
      const seen = (await f.limited.get(`${jobs}/${job.id}`).expect(200)).body;
      expect(seen.id).toBe(job.id);
      expect(seen.contract).toBeNull();
      await f.limited.get(contracts).expect(403);
      expect((await f.manager.get(`${jobs}/${job.id}`).expect(200)).body.contract).not.toBeNull();
    } finally {
      await f.cleanup();
    }
  });

  it('leaves the matrix in charge of a priority the contract does not set', async () => {
    const f = await fixture();
    try {
      await covered(f.manager, [f.site.id], {}, [level(1)]);
      const matching = await raise(f.manager, f.site.id, { impact: 2, urgency: 2 });
      const elsewhere = await raise(f.manager, f.annex.id, { impact: 2, urgency: 2 });
      expect(minutesFromRaising(matching, matching.fixDueAt)).toBeCloseTo(
        minutesFromRaising(elsewhere, elsewhere.fixDueAt),
        0,
      );
    } finally {
      await f.cleanup();
    }
  });

  it('uses the nearest contract, then the one that started last', async () => {
    const f = await fixture();
    try {
      await covered(f.manager, [f.site.id], { name: 'Estate' }, [level(1, { fixMinutes: 600 })]);
      await covered(f.manager, [f.building.id], { name: 'Block' }, [level(1, { fixMinutes: 120 })]);
      const block = await raise(f.manager, f.building.id);
      expect(minutesFromRaising(block, block.fixDueAt)).toBeCloseTo(120, 0);
      const estate = await raise(f.manager, f.site.id);
      expect(minutesFromRaising(estate, estate.fixDueAt)).toBeCloseTo(600, 0);

      await covered(f.manager, [f.annex.id], { name: 'Older', startsOn: addDays(today, -300) }, [
        level(1, { fixMinutes: 400 }),
      ]);
      await covered(f.manager, [f.annex.id], { name: 'Newer', startsOn: addDays(today, -20) }, [
        level(1, { fixMinutes: 200 }),
      ]);
      const annex = await raise(f.manager, f.annex.id);
      expect(minutesFromRaising(annex, annex.fixDueAt)).toBeCloseTo(200, 0);
    } finally {
      await f.cleanup();
    }
  });

  it('applies only an active client contract that is in its term', async () => {
    const f = await fixture();
    try {
      const cases: Record<string, unknown>[] = [
        { status: 'draft' },
        { kind: 'supplier' },
        { startsOn: addDays(today, 5) },
        { startsOn: addDays(today, -400), endsOn: addDays(today, -1) },
      ];
      for (const [index, overrides] of cases.entries()) {
        const place = (
          await f.admin
            .post('/api/locations')
            .send({ code: `P${index}`, name: `Place ${index}`, kind: 'site' })
            .expect(201)
        ).body;
        await covered(f.manager, [place.id], overrides);
        const job = await raise(f.manager, place.id);
        expect(minutesFromRaising(job, job.fixDueAt)).toBeCloseTo(240, 0);
        expect((await f.manager.get(`${jobs}/${job.id}`).expect(200)).body.contract).toBeNull();
      }
    } finally {
      await f.cleanup();
    }
  });

  it('keeps a job’s targets when the contract changes later, and stops applying one that was ended', async () => {
    const f = await fixture();
    try {
      const contract = await covered(f.manager, [f.site.id]);
      const job = await raise(f.manager, f.site.id);
      await f.manager
        .put(`${contracts}/${contract.id}/service-levels`)
        .send({ version: contract.version, rows: [level(1, { fixMinutes: 999 })] })
        .expect(200);
      expect((await f.manager.get(`${jobs}/${job.id}`).expect(200)).body.fixDueAt).toBe(job.fixDueAt);
      const fresh = await raise(f.manager, f.site.id);
      expect(minutesFromRaising(fresh, fresh.fixDueAt)).toBeCloseTo(999, 0);

      const current = (await f.manager.get(`${contracts}/${contract.id}`).expect(200)).body;
      await f.manager
        .put(`${contracts}/${contract.id}`)
        .send({ ...body(), version: current.version, status: 'terminated' })
        .expect(200);
      const after = await raise(f.manager, f.site.id);
      expect(minutesFromRaising(after, after.fixDueAt)).toBeCloseTo(240, 0);
      // The job raised while it ran still names it.
      expect((await f.manager.get(`${jobs}/${job.id}`).expect(200)).body.contract).toMatchObject({ id: contract.id });
    } finally {
      await f.cleanup();
    }
  });

  it('sets a request’s targets from the contract, and its job keeps them and the contract', async () => {
    const f = await fixture();
    try {
      const contract = await covered(f.manager, [f.site.id], {}, [
        level(3, { fixMinutes: 700, attendMinutes: 400, respondMinutes: 200 }),
      ]);
      const raised = (
        await f.reporter
          .post(helpdesk + '/requests')
          .send({
            submissionId: randomUUID(),
            title: 'Water leak',
            description: 'Water near a socket.',
            locationId: f.site.id,
            typeId: f.requestType.id,
          })
          .expect(201)
      ).body;
      expect(raised.priority).toBe(3);
      expect(minutesFromRaising(raised, raised.responseDueAt)).toBeCloseTo(200, 0);
      const record = (await f.manager.get(helpdesk + '/requests/' + raised.id).expect(200)).body;
      expect(minutesFromRaising(record, record.fixDueAt)).toBeCloseTo(700, 0);
      const made = (
        await f.manager
          .post(jobs + '/from-request/' + raised.id)
          .send({ submissionId: randomUUID(), requestVersion: raised.version, jobs: [{ title: 'Stop the leak' }] })
          .expect(201)
      ).body;
      expect(made[0].fixDueAt).toBe(record.fixDueAt);
      expect((await f.manager.get(`${jobs}/${made[0].id}`).expect(200)).body.contract).toMatchObject({
        id: contract.id,
      });
    } finally {
      await f.cleanup();
    }
  });

  it('stops applying a contract once the plan no longer includes contracts', async () => {
    const f = await fixture();
    const owner = ownerDb();
    try {
      await covered(f.manager, [f.site.id]);
      const before = await raise(f.manager, f.site.id);
      expect(minutesFromRaising(before, before.fixDueAt)).toBeCloseTo(90, 0);
      await owner.tenant.update({ where: { id: f.tenant.id }, data: { plan: 'starter' } });
      const after = await raise(f.manager, f.site.id);
      expect(minutesFromRaising(after, after.fixDueAt)).toBeCloseTo(240, 0);
      expect((await f.manager.get(`${jobs}/${after.id}`).expect(200)).body.contract).toBeNull();
    } finally {
      await owner.$disconnect();
      await f.cleanup();
    }
  });
});

describe('editing a contract after people change', () => {
  it('keeps the person who looks after it even once they have left, and refuses a new one who is not active', async () => {
    const f = await fixture();
    try {
      const made = (
        await f.manager
          .post(contracts)
          .send(body({ ownerId: f.accounts.finance.memberships[0] }))
          .expect(201)
      ).body;
      await withTenant(db, f.tenant.id, (tx) =>
        tx.membership.updateMany({ where: { id: f.accounts.finance.memberships[0]! }, data: { status: 'suspended' } }),
      );
      const put = (overrides: Record<string, unknown>) =>
        f.manager.put(`${contracts}/${made.id}`).send({ ...body(), version: made.version, ...overrides });
      // Other changes still save, and the person stays named.
      const saved = (await put({ ownerId: f.accounts.finance.memberships[0], name: 'Renamed' }).expect(200)).body;
      expect(saved).toMatchObject({ name: 'Renamed', ownerId: f.accounts.finance.memberships[0] });
      // But they can't be named on another contract.
      await f.manager
        .post(contracts)
        .send(body({ ownerId: f.accounts.finance.memberships[0] }))
        .expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('says a date is not found, not a contract', async () => {
    const f = await fixture();
    try {
      const made = (await f.manager.post(contracts).send(body()).expect(201)).body;
      const res = await f.manager.delete(`${contracts}/${made.id}/dates/${randomUUID()}`).expect(404);
      expect(res.body.message).toBe('Date not found.');
      await f.manager
        .put(`${contracts}/${made.id}/dates/${randomUUID()}`)
        .send({ label: 'x', on: today, done: false })
        .expect(404);
    } finally {
      await f.cleanup();
    }
  });
});
