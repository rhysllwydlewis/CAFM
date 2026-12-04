import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { addDays, addMonths, localDate } from '@fmstead/shared';
import { measureKpi } from '../src/modules/contracts/contract-performance';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = ownerDb();
const today = localDate(new Date(), 'Europe/London');
/** The month before this one, which has ended and so can be finalised. */
const last = addMonths(today.slice(0, 7) + '-01', -1).slice(0, 7);
const before = addMonths(today.slice(0, 7) + '-01', -2).slice(0, 7);
const thisMonth = today.slice(0, 7);
const contracts = '/api/contracts';
const jobs = '/api/work-orders';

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
  const accounts = {
    admin: await createTestAccount(db, [mine.tenant.id], undefined, 'super_user'),
    manager: await createTestAccount(db, [mine.tenant.id], undefined, 'fm_manager'),
    finance: await createTestAccount(db, [mine.tenant.id], undefined, 'finance'),
    tech: await createTestAccount(db, [mine.tenant.id], undefined, 'technician'),
    outsider: await createTestAccount(db, [other.tenant.id], undefined, 'super_user'),
  };
  const logIn = async ({ email, password }: { email: string; password: string }) =>
    (await signIn(app, email, password)).agent;
  const [admin, manager, finance, tech, outsider] = await Promise.all(Object.values(accounts).map(logIn));
  const site = (await admin!.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201))
    .body;
  const annex = (await admin!.post('/api/locations').send({ code: 'ANNEX', name: 'Annex', kind: 'site' }).expect(201))
    .body;
  const cleanup = async () => {
    await mine.cleanup();
    await other.cleanup();
  };
  return {
    tenant: mine.tenant,
    admin: admin!,
    manager: manager!,
    finance: finance!,
    tech: tech!,
    outsider: outsider!,
    site,
    annex,
    cleanup,
  };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
type Agent = Fixture['admin'];

/** A client contract worth 684,000 a year (57,000 a month) covering the main site, with a credit of 0.45% a missed KPI. */
async function contract(f: Fixture, overrides: Record<string, unknown> = {}, coverage = [f.site.id]) {
  const made = (
    await f.manager
      .post(contracts)
      .send({
        name: 'Total FM',
        kind: 'client',
        counterparty: 'Riverside Academy Trust',
        status: 'active',
        startsOn: addDays(today, -400),
        endsOn: addDays(today, 800),
        annualValueMinor: 68_400_000,
        ...overrides,
      })
      .expect(201)
  ).body;
  const placed = (
    await f.manager
      .put(`${contracts}/${made.id}/locations`)
      .send({ version: made.version, locationIds: coverage })
      .expect(200)
  ).body;
  return (
    await f.manager
      .put(`${contracts}/${made.id}/mechanism`)
      .send({ version: placed.version, creditBps: 45, capBps: 1000, disputeDays: 10 })
      .expect(200)
  ).body as { version: number } & Record<string, unknown> & { id?: string };
}

const kpi = (overrides: Record<string, unknown> = {}) => ({
  name: 'Fix in time',
  measure: 'sla_fix',
  target: 90,
  ...overrides,
});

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
  ).body as { id: string; number: string };

const at = (month: string, dayOfMonth: number, hour = 10) =>
  new Date(`${month}-${String(dayOfMonth).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`);

/** Sets when a job's fix was due and when it was done, in a month, so that month can be measured. */
const setFix = (jobId: string, month: string, due: number, done: number | null, extra: Record<string, unknown> = {}) =>
  owner.workOrder.update({
    where: { id: jobId },
    data: {
      fixDueAt: at(month, due),
      completedAt: done === null ? null : at(month, done),
      status: done === null ? 'logged' : 'completed',
      ...extra,
    },
  });

async function made(f: Fixture) {
  const c = await contract(f);
  const id = (await f.manager.get(contracts).expect(200)).body.items[0].id as string;
  void c;
  return id;
}

describe('KPIs', () => {
  it('defines KPIs that keep to what their measure means', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      const url = `${contracts}/${id}/kpis`;
      const added = (await f.manager.post(url).send(kpi()).expect(201)).body;
      expect(added).toMatchObject({
        name: 'Fix in time',
        measure: 'sla_fix',
        target: 90,
        unit: 'percent',
        active: true,
      });
      await f.manager
        .post(url)
        .send(kpi({ target: 120 }))
        .expect(400);
      await f.manager
        .post(url)
        .send(kpi({ unit: 'rating' }))
        .expect(400);
      await f.manager
        .post(url)
        .send(kpi({ comparison: 'at_most' }))
        .expect(400);
      await f.manager
        .post(url)
        .send(kpi({ config: { graceDays: 2 } }))
        .expect(400);
      await f.manager
        .post(url)
        .send(kpi({ measure: 'ppm_on_time', config: { priorities: [1] } }))
        .expect(400);
      await f.manager
        .post(url)
        .send(kpi({ config: { priorities: [9] } }))
        .expect(400);
      await f.manager
        .post(url)
        .send(kpi({ measure: 'csat', unit: 'rating', target: 6 }))
        .expect(400);
      await f.manager
        .post(url)
        .send(kpi({ measure: 'manual', comparison: 'at_most', unit: 'number', target: 3 }))
        .expect(201);
      await f.manager
        .post(url)
        .send({ ...kpi(), tenantId: randomUUID() })
        .expect(400);
      expect((await f.manager.get(url).expect(200)).body.map(({ name }: { name: string }) => name)).toEqual([
        'Fix in time',
        'Fix in time',
      ]);

      const changed = (
        await f.manager
          .put(`${url}/${added.id}`)
          .send({ ...kpi({ target: 95 }), active: true })
          .expect(200)
      ).body;
      expect(changed.target).toBe(95);
      await f.manager
        .put(`${url}/${randomUUID()}`)
        .send({ ...kpi(), active: true })
        .expect(404);
    } finally {
      await f.cleanup();
    }
  });

  it('needs the permission, keeps organisations apart and stops once the contract has ended', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      const url = `${contracts}/${id}/kpis`;
      await f.manager.post(url).send(kpi()).expect(201);
      await f.finance.get(url).expect(200);
      await f.finance.post(url).send(kpi()).expect(403);
      await f.tech.get(url).expect(403);
      await f.outsider.get(url).expect(404);
      await f.outsider.post(url).send(kpi()).expect(404);
      await f.outsider.get(`${contracts}/${id}/scorecards/${last}`).expect(404);
      const current = (await f.manager.get(`${contracts}/${id}`).expect(200)).body;
      await f.manager
        .put(`${contracts}/${id}`)
        .send({
          name: current.name,
          kind: current.kind,
          counterparty: current.counterparty,
          startsOn: current.startsOn,
          endsOn: current.endsOn,
          version: current.version,
          status: 'terminated',
        })
        .expect(200);
      await f.manager.post(url).send(kpi()).expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('sets the credit, the cap and the dispute window, against the version', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      const current = (await f.manager.get(`${contracts}/${id}`).expect(200)).body;
      expect(current).toMatchObject({ creditBps: 45, capBps: 1000, disputeDays: 10 });
      const url = `${contracts}/${id}/mechanism`;
      const set = (version: number, overrides: Record<string, unknown> = {}) =>
        f.manager.put(url).send({ version, creditBps: 50, capBps: 800, disputeDays: 5, ...overrides });
      await set(current.version, { creditBps: 10_001 }).expect(400);
      await set(current.version, { disputeDays: 61 }).expect(400);
      await set(current.version, { extra: 1 }).expect(400);
      const saved = (await set(current.version, { exclusionsNote: 'Force majeure' }).expect(200)).body;
      expect(saved).toMatchObject({ creditBps: 50, capBps: 800, disputeDays: 5, exclusionsNote: 'Force majeure' });
      await set(current.version).expect(409);
      await f.finance.put(url).send({ version: saved.version, creditBps: null, capBps: 0, disputeDays: 0 }).expect(403);
      // No credit at all is allowed.
      await set(saved.version, { creditBps: null }).expect(200);
    } finally {
      await f.cleanup();
    }
  });
});

describe('scorecards worked out from the jobs', () => {
  it('counts the jobs whose time has come, explains each miss, and leaves out what is not yet due', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      await f.manager.post(`${contracts}/${id}/kpis`).send(kpi()).expect(201);
      const [inTime, late, notDone, notYet, cancelled, elsewhere] = await Promise.all([
        raise(f.manager, f.site.id),
        raise(f.manager, f.site.id),
        raise(f.manager, f.site.id),
        raise(f.manager, f.site.id),
        raise(f.manager, f.site.id),
        raise(f.manager, f.annex.id),
      ]);
      await setFix(inTime.id, last, 10, 9);
      await setFix(late.id, last, 10, 12);
      await setFix(notDone.id, last, 11, null);
      // Due next month, so it is not part of last month, and in the future so it is not counted yet.
      await owner.workOrder.update({ where: { id: notYet.id }, data: { fixDueAt: addDaysAt(today, 30) } });
      await setFix(cancelled.id, last, 10, null, { status: 'cancelled' });
      // At a place the contract does not cover.
      await setFix(elsewhere.id, last, 10, 12);

      const card = (await f.manager.get(`${contracts}/${id}/scorecards/${last}`).expect(200)).body;
      expect(card).toMatchObject({ period: last, status: 'open', canFinalise: true, measured: 1, met: 0 });
      const [result] = card.results;
      expect(result).toMatchObject({ actual: 33.33, numerator: 1, denominator: 3, met: false, excluded: 0 });
      expect(result.failures.map(({ number }: { number: string }) => number).sort()).toEqual(
        [late.number, notDone.number].sort(),
      );
      expect(result.failures.find(({ number }: { number: string }) => number === late.number).reason).toMatch(
        /^Fix was due .*, done /,
      );
      expect(result.failures.find(({ number }: { number: string }) => number === notDone.number).reason).toMatch(
        /not done\.$/,
      );
      // This month is still open and cannot be finalised.
      expect((await f.manager.get(`${contracts}/${id}/scorecards/${thisMonth}`).expect(200)).body.canFinalise).toBe(
        false,
      );
      await f.manager.get(`${contracts}/${id}/scorecards/2026-13`).expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('narrows a job measure to some priorities, and takes a job linked to the contract or at a covered place', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      await f.manager
        .post(`${contracts}/${id}/kpis`)
        .send(kpi({ name: 'P1 fixes', config: { priorities: [1] } }))
        .expect(201);
      const emergency = await raise(f.manager, f.site.id);
      const routine = await raise(f.manager, f.site.id, { impact: 2, urgency: 2 });
      await setFix(emergency.id, last, 10, 9);
      await setFix(routine.id, last, 10, 12);
      // A job raised before the contract covered the place has no contract of its own, and counts by its place.
      await owner.workOrder.update({ where: { id: emergency.id }, data: { contractId: null } });
      const [result] = (await f.manager.get(`${contracts}/${id}/scorecards/${last}`).expect(200)).body.results;
      expect(result).toMatchObject({ actual: 100, numerator: 1, denominator: 1, met: true });
    } finally {
      await f.cleanup();
    }
  });

  it('counts only linked jobs for a supplier contract', async () => {
    const f = await fixture();
    try {
      const supplier = (
        await f.manager
          .post(contracts)
          .send({
            name: 'Lifts',
            kind: 'supplier',
            counterparty: 'Apex Lifts',
            status: 'active',
            startsOn: addDays(today, -400),
            endsOn: addDays(today, 400),
          })
          .expect(201)
      ).body;
      await f.manager
        .put(`${contracts}/${supplier.id}/locations`)
        .send({ version: supplier.version, locationIds: [f.site.id] })
        .expect(200);
      await f.manager.post(`${contracts}/${supplier.id}/kpis`).send(kpi()).expect(201);
      const job = await raise(f.manager, f.site.id);
      await setFix(job.id, last, 10, 12);
      const [result] = (await f.manager.get(`${contracts}/${supplier.id}/scorecards/${last}`).expect(200)).body.results;
      // The job is at a covered place but is not the supplier's.
      expect(result).toMatchObject({ actual: null, numerator: 0, denominator: 0, met: null });
    } finally {
      await f.cleanup();
    }
  });

  it('measures planned maintenance done on time, by criticality, with days of grace', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      const url = `${contracts}/${id}/kpis`;
      const pump = (await f.admin.post('/api/assets').send({ name: 'Pump', locationId: f.site.id }).expect(201)).body;
      const fan = (await f.admin.post('/api/assets').send({ name: 'Fan', locationId: f.site.id }).expect(201)).body;
      const schedule = (criticality: string, assetId: string) =>
        f.admin
          .post('/api/ppm/schedules')
          .send({
            title: criticality + ' check',
            criticality,
            discipline: 'Mechanical',
            frequency: { type: 'calendar', unit: 'month', interval: 1 },
            mode: 'fixed',
            startsOn: today,
            leadDays: 28,
            durationMinutes: 90,
            priority: 3,
            assets: [{ assetId }],
          })
          .expect(201);
      await schedule('statutory', pump.id);
      await schedule('optimal', fan.id);
      await f.admin.post('/api/ppm/generate').send({}).expect(201);
      const visits = await owner.workOrder.findMany({
        where: { tenantId: f.tenant.id, type: 'ppm' },
        include: { ppmScheduleAsset: { include: { schedule: true } } },
      });
      expect(visits).toHaveLength(2);
      const of = (criticality: string) => visits.find((v) => v.ppmScheduleAsset!.schedule.criticality === criticality)!;
      const due = new Date(`${last}-10T00:00:00Z`);
      await owner.workOrder.update({
        where: { id: of('statutory').id },
        data: { scheduledFor: due, completedAt: at(last, 10) },
      });
      // Four days late.
      await owner.workOrder.update({
        where: { id: of('optimal').id },
        data: { scheduledFor: due, completedAt: at(last, 14) },
      });

      const measure = async (name: string, config: object) => {
        await f.manager
          .post(url)
          .send(kpi({ name, measure: 'ppm_on_time', target: 95, config }))
          .expect(201);
        const card = (await f.manager.get(`${contracts}/${id}/scorecards/${last}`).expect(200)).body;
        return card.results.find((r: { name: string }) => r.name === name);
      };
      expect(await measure('Statutory', { criticality: ['statutory'] })).toMatchObject({
        actual: 100,
        numerator: 1,
        denominator: 1,
        met: true,
      });
      const all = await measure('All visits', {});
      expect(all).toMatchObject({ actual: 50, numerator: 1, denominator: 2, met: false });
      expect(all.failures[0].reason).toMatch(/^The visit was due /);
      expect(await measure('With grace', { graceDays: 5 })).toMatchObject({ actual: 100, denominator: 2, met: true });
    } finally {
      await f.cleanup();
    }
  });

  it('works out customer satisfaction from the ratings of requests at the covered places', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      await f.manager
        .post(`${contracts}/${id}/kpis`)
        .send({ name: 'Customer satisfaction', measure: 'csat', unit: 'rating', target: 4.2 })
        .expect(201);
      const type = await owner.requestType.create({
        data: { tenantId: f.tenant.id, name: 'Leak', category: 'Plumbing', problemCode: 'Leak' },
      });
      const requestAt = async (locationId: string, rating: number) =>
        owner.serviceRequest.create({
          data: {
            tenantId: f.tenant.id,
            number: 'REQ-' + randomUUID().slice(0, 8),
            title: 'x',
            description: 'x',
            locationId,
            typeId: type.id,
            channel: 'portal',
            impact: 2,
            urgency: 2,
            priority: 3,
            rating,
            ratedAt: new Date(),
            submissionKey: randomUUID(),
            submissionHash: 'x',
          },
        });
      await requestAt(f.site.id, 5);
      await requestAt(f.site.id, 4);
      await requestAt(f.annex.id, 1);
      const [result] = (await f.manager.get(`${contracts}/${id}/scorecards/${thisMonth}`).expect(200)).body.results;
      expect(result).toMatchObject({ actual: 4.5, denominator: 2, met: true });
    } finally {
      await f.cleanup();
    }
  });

  it('leaves out excluded jobs and runs of days, and says how many', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      await f.manager.post(`${contracts}/${id}/kpis`).send(kpi()).expect(201);
      const [good, delayed, storm] = await Promise.all([
        raise(f.manager, f.site.id),
        raise(f.manager, f.site.id),
        raise(f.manager, f.site.id),
      ]);
      await setFix(good.id, last, 10, 9);
      await setFix(delayed.id, last, 10, 14);
      await setFix(storm.id, last, 10, 14);
      const url = `${contracts}/${id}/exclusions`;
      const card = async () =>
        (await f.manager.get(`${contracts}/${id}/scorecards/${last}`).expect(200)).body.results[0];
      expect(await card()).toMatchObject({ actual: 33.33, denominator: 3, excluded: 0 });

      await f.manager
        .post(url)
        .send({ kind: 'client_delay', reason: 'No access', workOrderId: randomUUID() })
        .expect(422);
      await f.manager.post(url).send({ kind: 'client_delay', reason: '', workOrderId: delayed.id }).expect(400);
      const one = (
        await f.manager
          .post(url)
          .send({ kind: 'client_delay', reason: 'Site closed to us', workOrderId: delayed.id })
          .expect(201)
      ).body;
      expect(await card()).toMatchObject({ actual: 50, denominator: 2, excluded: 1 });
      // Every job raised today (all of them here) is left out by a run of days that includes today.
      await f.manager
        .post(url)
        .send({ kind: 'force_majeure', reason: 'Storm', startsOn: addDays(today, -1), endsOn: addDays(today, 1) })
        .expect(201);
      expect(await card()).toMatchObject({ actual: null, denominator: 0, excluded: 3 });
      await f.manager
        .post(url)
        .send({ kind: 'force_majeure', reason: 'Storm', startsOn: today, endsOn: addDays(today, -1) })
        .expect(400);
      expect(((await f.manager.get(url).expect(200)).body as unknown[]).length).toBe(2);
      await f.manager.delete(`${url}/${one.id}`).expect(200);
      await f.manager.delete(`${url}/${randomUUID()}`).expect(404);
      await f.outsider.get(url).expect(404);
      await f.finance.post(url).send({ kind: 'other', reason: 'x', workOrderId: good.id }).expect(403);
    } finally {
      await f.cleanup();
    }
  });
});

describe('manual figures', () => {
  it('takes a typed-in figure for a KPI that is not worked out, and refuses the rest', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      const url = `${contracts}/${id}`;
      const manual = (
        await f.manager
          .post(`${url}/kpis`)
          .send({ name: 'Calls answered', measure: 'manual', unit: 'percent', target: 90 })
          .expect(201)
      ).body;
      const auto = (await f.manager.post(`${url}/kpis`).send(kpi()).expect(201)).body;
      const put = (kpiId: string, month: string, body: object) =>
        f.manager.put(`${url}/scorecards/${month}/kpis/${kpiId}`).send(body);
      await put(auto.id, last, { value: 90 }).expect(422);
      await put(manual.id, last, { value: 101 }).expect(422);
      await put(manual.id, last, { value: -1 }).expect(400);
      await put(manual.id, addMonths(thisMonth + '-01', 2).slice(0, 7), { value: 90 }).expect(422);
      await put(randomUUID(), last, { value: 90 }).expect(404);
      await f.finance.put(`${url}/scorecards/${last}/kpis/${manual.id}`).send({ value: 90 }).expect(403);
      const card = (await put(manual.id, last, { value: 94, note: 'From the phone system' }).expect(200)).body;
      const result = card.results.find(({ kpiId }: { kpiId: string }) => kpiId === manual.id);
      expect(result).toMatchObject({ actual: 94, met: true, source: 'manual', note: 'From the phone system' });
      // Typing it again replaces it.
      expect(
        (await put(manual.id, last, { value: 80 }).expect(200)).body.results.find(
          ({ kpiId }: { kpiId: string }) => kpiId === manual.id,
        ),
      ).toMatchObject({ actual: 80, met: false });
    } finally {
      await f.cleanup();
    }
  });
});

describe('finalising a month and its credits', () => {
  /** Two failed KPIs (fix and respond) and one that is met. */
  async function failing(f: Fixture, mechanism: Record<string, unknown> = {}) {
    const id = await made(f);
    if (Object.keys(mechanism).length) {
      const current = (await f.manager.get(`${contracts}/${id}`).expect(200)).body;
      await f.manager
        .put(`${contracts}/${id}/mechanism`)
        .send({ version: current.version, creditBps: 45, capBps: 1000, disputeDays: 10, ...mechanism })
        .expect(200);
    }
    const url = `${contracts}/${id}`;
    await f.manager
      .post(`${url}/kpis`)
      .send(kpi({ name: 'Fix in time' }))
      .expect(201);
    await f.manager
      .post(`${url}/kpis`)
      .send(kpi({ name: 'Respond in time', measure: 'sla_respond', target: 95 }))
      .expect(201);
    await f.manager
      .post(`${url}/kpis`)
      .send(kpi({ name: 'Attend in time', measure: 'sla_attend', target: 50 }))
      .expect(201);
    const job = await raise(f.manager, f.site.id);
    await owner.workOrder.update({
      where: { id: job.id },
      data: {
        fixDueAt: at(last, 10),
        completedAt: at(last, 12),
        status: 'completed',
        responseDueAt: at(last, 10),
        firstResponseAt: at(last, 11),
        attendDueAt: at(last, 10),
        attendedAt: at(last, 9),
      },
    });
    return { id, url, job };
  }

  it('keeps the results and proposes a credit for each missed KPI', async () => {
    const f = await fixture();
    try {
      const { url, job } = await failing(f);
      const open = (await f.manager.get(`${url}/scorecards/${last}`).expect(200)).body;
      // 57,000 a month at 0.45% is 256.50 each, so 25,650 minor units.
      expect(open.credits).toMatchObject({ monthlyFeeMinor: 5_700_000, capMinor: 570_000, totalMinor: 51_300 });
      expect(open).toMatchObject({ measured: 3, met: 1 });

      const final = (await f.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(201)).body;
      expect(final).toMatchObject({ status: 'final', canFinalise: false });
      expect(final.deductions).toHaveLength(2);
      expect(final.deductions.map(({ kpiName }: { kpiName: string }) => kpiName).sort()).toEqual([
        'Fix in time',
        'Respond in time',
      ]);
      expect(final.deductions[0]).toMatchObject({
        amountMinor: 25_650,
        status: 'proposed',
        canDispute: true,
        finalAmountMinor: null,
      });
      expect(final.deductions[0].reason).toMatch(/against a target of 9[05]%.*0\.45% of the month’s fee/);
      expect(final.credits.totalMinor).toBe(51_300);

      // The month is kept as it was: changing the job afterwards does not rewrite it.
      await setFix(job.id, last, 10, 9);
      const again = (await f.manager.get(`${url}/scorecards/${last}`).expect(200)).body;
      expect(again.status).toBe('final');
      expect(again.results.find(({ name }: { name: string }) => name === 'Fix in time')).toMatchObject({
        actual: 0,
        met: false,
      });
      await f.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(409);
      // And its exclusions can no longer be taken back.
      const exclusion = (
        await f.manager.post(`${url}/exclusions`).send({ kind: 'other', reason: 'x', workOrderId: job.id }).expect(201)
      ).body;
      await f.manager.delete(`${url}/exclusions/${exclusion.id}`).expect(422);
      expect(((await f.manager.get(`${url}/deductions`).expect(200)).body as unknown[]).length).toBe(2);
    } finally {
      await f.cleanup();
    }
  });

  it('never takes a month past its cap, and can have no credit at all', async () => {
    const f = await fixture();
    try {
      // The cap is 0.30% of 57,000: 17,100. The first credit is cut to it and the second has nothing left.
      const { url } = await failing(f, { capBps: 30 });
      const final = (await f.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(201)).body;
      expect(final.deductions.map(({ amountMinor }: { amountMinor: number }) => amountMinor)).toEqual([17_100]);
      expect(final.credits).toMatchObject({ totalMinor: 17_100, capMinor: 17_100 });
      expect(final.deductions[0].reason).toMatch(/cut to the most the month can carry/);
    } finally {
      await f.cleanup();
    }
    const g = await fixture();
    try {
      const { url } = await failing(g, { creditBps: null });
      const final = (await g.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(201)).body;
      expect(final.deductions).toEqual([]);
      expect(final.credits.totalMinor).toBe(0);
    } finally {
      await g.cleanup();
    }
  });

  it('lets only one of two simultaneous finalisations or decisions on a credit succeed', async () => {
    const f = await fixture();
    try {
      const { url } = await failing(f, {});
      const both = await Promise.all([
        f.manager.post(`${url}/scorecards/${last}/finalise`).send({}),
        f.manager.post(`${url}/scorecards/${last}/finalise`).send({}),
      ]);
      expect(both.map(({ status }) => status).sort()).toEqual([201, 409]);
      const [credit] = (await f.manager.get(`${url}/deductions`).expect(200)).body as { id: string }[];
      const decisions = await Promise.all([
        f.manager.post(`${url}/deductions/${credit!.id}/agree`).send({}),
        f.manager.post(`${url}/deductions/${credit!.id}/dispute`).send({ note: 'Not our fault' }),
      ]);
      // The loser is refused, either as a conflict or because the credit is no longer in the state it needs.
      expect(decisions.filter(({ status }) => status === 201)).toHaveLength(1);
      expect(decisions.filter(({ status }) => [409, 422].includes(status))).toHaveLength(1);
    } finally {
      await f.cleanup();
    }
  });

  it('uses a KPI’s own credit, and none for a KPI that cannot cost one', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      const url = `${contracts}/${id}`;
      await f.manager
        .post(`${url}/kpis`)
        .send(kpi({ name: 'Fix in time', creditBps: 100 }))
        .expect(201);
      await f.manager
        .post(`${url}/kpis`)
        .send(kpi({ name: 'Respond', measure: 'sla_respond', target: 95, deducts: false }))
        .expect(201);
      const job = await raise(f.manager, f.site.id);
      await owner.workOrder.update({
        where: { id: job.id },
        data: {
          fixDueAt: at(last, 10),
          completedAt: at(last, 12),
          status: 'completed',
          responseDueAt: at(last, 10),
          firstResponseAt: at(last, 12),
        },
      });
      const final = (await f.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(201)).body;
      // 1% of 57,000 is 570.00. The response was missed too, but that KPI does not deduct.
      expect(
        final.deductions.map(({ amountMinor, kpiName }: { amountMinor: number; kpiName: string }) => [
          kpiName,
          amountMinor,
        ]),
      ).toEqual([['Fix in time', 57_000]]);
      expect(final.results.find(({ name }: { name: string }) => name === 'Respond')).toMatchObject({ met: false });
    } finally {
      await f.cleanup();
    }
  });

  it('shows the previous months as a trend, from the months already finalised', async () => {
    const f = await fixture();
    try {
      const { url } = await failing(f);
      await f.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(201);
      const card = (await f.manager.get(`${url}/scorecards/${thisMonth}`).expect(200)).body;
      const fix = card.results.find(({ name }: { name: string }) => name === 'Fix in time');
      expect(fix.trend).toHaveLength(6);
      // Last month's figure is the second from the end, and there is nothing before it.
      expect(fix.trend.at(-2)).toBe(0);
      expect(fix.trend.slice(0, 4)).toEqual([null, null, null, null]);
    } finally {
      await f.cleanup();
    }
  });

  it('refuses a month that has not ended, one with nothing to measure, and one missing a typed figure', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      const url = `${contracts}/${id}`;
      await f.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(422);
      await f.manager.post(`${url}/kpis`).send(kpi()).expect(201);
      await f.manager.post(`${url}/scorecards/${thisMonth}/finalise`).send({}).expect(422);
      const manual = (
        await f.manager
          .post(`${url}/kpis`)
          .send({ name: 'Calls', measure: 'manual', unit: 'percent', target: 90 })
          .expect(201)
      ).body;
      const res = await f.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(422);
      expect(res.body.message).toContain('Calls');
      await f.manager.put(`${url}/scorecards/${last}/kpis/${manual.id}`).send({ value: 95 }).expect(200);
      await f.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(201);
      // A finalised month's typed figures are fixed.
      await f.manager.put(`${url}/scorecards/${last}/kpis/${manual.id}`).send({ value: 10 }).expect(422);
      await f.finance.post(`${url}/scorecards/${before}/finalise`).send({}).expect(403);
    } finally {
      await f.cleanup();
    }
  });
});

describe('measuring faithfully', () => {
  it('measures every matching job, however many pages it takes', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      const ids = await Promise.all([1, 2, 3, 4, 5].map(() => raise(f.manager, f.site.id)));
      for (const [index, job] of ids.entries()) await setFix(job.id, last, 10, index < 3 ? 9 : 12);
      const row = await owner.contract.findFirstOrThrow({
        where: { id },
        include: { locations: { select: { locationId: true } } },
      });
      const result = await withTenant(db, f.tenant.id, (tx) =>
        measureKpi(tx, row, { measure: 'sla_fix', config: {} }, last, { jobs: new Set(), ranges: [] }, new Date(), 2),
      );
      expect(result).toMatchObject({ actual: 60, numerator: 3, denominator: 5 });
    } finally {
      await f.cleanup();
    }
  });

  it('does not count a job whose clock is stopped as late', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      await f.manager.post(`${contracts}/${id}/kpis`).send(kpi()).expect(201);
      const [paused, ordinary] = await Promise.all([raise(f.manager, f.site.id), raise(f.manager, f.site.id)]);
      await setFix(paused.id, last, 10, null, {
        status: 'paused',
        pauseReason: 'awaiting_access',
        slaPausedAt: at(last, 9),
      });
      await setFix(ordinary.id, last, 10, 9);
      const card = (await f.manager.get(`${contracts}/${id}/scorecards/${last}`).expect(200)).body;
      expect(card.results[0]).toMatchObject({ actual: 100, numerator: 1, denominator: 1, failures: [] });
    } finally {
      await f.cleanup();
    }
  });

  it('waits to finalise a month while a planned visit is still inside its grace period', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      const url = `${contracts}/${id}`;
      const pump = (await f.admin.post('/api/assets').send({ name: 'Pump', locationId: f.site.id }).expect(201)).body;
      await f.admin
        .post('/api/ppm/schedules')
        .send({
          title: 'Pump check',
          criticality: 'statutory',
          discipline: 'Mechanical',
          frequency: { type: 'calendar', unit: 'month', interval: 1 },
          mode: 'fixed',
          startsOn: today,
          leadDays: 28,
          durationMinutes: 90,
          priority: 3,
          assets: [{ assetId: pump.id }],
        })
        .expect(201);
      await f.admin.post('/api/ppm/generate').send({}).expect(201);
      const visit = await owner.workOrder.findFirstOrThrow({ where: { tenantId: f.tenant.id, type: 'ppm' } });
      // The last day of last month, with a long grace period still running.
      await owner.workOrder.update({
        where: { id: visit.id },
        data: { scheduledFor: new Date(`${addDays(`${thisMonth}-01`, -1)}T00:00:00Z`), completedAt: null },
      });
      await f.manager
        .post(`${url}/kpis`)
        .send(kpi({ name: 'On time', measure: 'ppm_on_time', target: 95, config: { graceDays: 30 } }))
        .expect(201);
      const card = (await f.manager.get(`${url}/scorecards/${last}`).expect(200)).body;
      expect(card).toMatchObject({ canFinalise: false, pendingVisits: 1 });
      const refused = await f.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(422);
      expect(refused.body.message).toContain('grace period');
      // Once the visit is done it counts, and the month can be finalised.
      await owner.workOrder.update({ where: { id: visit.id }, data: { completedAt: at(last, 28) } });
      expect((await f.manager.get(`${url}/scorecards/${last}`).expect(200)).body).toMatchObject({
        canFinalise: true,
        pendingVisits: 0,
      });
      await f.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(201);
    } finally {
      await f.cleanup();
    }
  });

  it('keeps a finalised month’s targets and outcomes when the KPI is edited afterwards', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      const url = `${contracts}/${id}`;
      const added = (
        await f.manager
          .post(`${url}/kpis`)
          .send(kpi({ name: 'Fix in time', target: 90 }))
          .expect(201)
      ).body;
      const job = await raise(f.manager, f.site.id);
      await setFix(job.id, last, 10, 12);
      await f.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(201);
      await f.manager
        .put(`${url}/kpis/${added.id}`)
        .send({ name: 'Renamed', measure: 'sla_fix', target: 5, active: false })
        .expect(200);
      const [result] = (await f.manager.get(`${url}/scorecards/${last}`).expect(200)).body.results;
      expect(result).toMatchObject({ name: 'Fix in time', target: 90, comparison: 'at_least', actual: 0, met: false });
    } finally {
      await f.cleanup();
    }
  });
});

describe('terms and terminated contracts', () => {
  it('refuses a month outside the contract’s term', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      const url = `${contracts}/${id}`;
      const manual = (
        await f.manager
          .post(`${url}/kpis`)
          .send({ name: 'Calls', measure: 'manual', unit: 'percent', target: 90 })
          .expect(201)
      ).body;
      // The contract began 400 days ago, so a month three years back is before it.
      const early = addMonths(`${thisMonth}-01`, -36).slice(0, 7);
      await f.manager.post(`${url}/scorecards/${early}/finalise`).send({}).expect(422);
      await f.manager.put(`${url}/scorecards/${early}/kpis/${manual.id}`).send({ value: 95 }).expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('still takes a typed figure and finalises the month once the contract has been terminated', async () => {
    const f = await fixture();
    try {
      const id = await made(f);
      const url = `${contracts}/${id}`;
      const manual = (
        await f.manager
          .post(`${url}/kpis`)
          .send({ name: 'Calls', measure: 'manual', unit: 'percent', target: 90 })
          .expect(201)
      ).body;
      const current = (await f.manager.get(url).expect(200)).body;
      await f.manager
        .put(url)
        .send({
          name: current.name,
          kind: current.kind,
          counterparty: current.counterparty,
          startsOn: current.startsOn,
          endsOn: current.endsOn,
          version: current.version,
          status: 'terminated',
        })
        .expect(200);
      await f.manager.put(`${url}/scorecards/${last}/kpis/${manual.id}`).send({ value: 95 }).expect(200);
      await f.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(201);
    } finally {
      await f.cleanup();
    }
  });
});

describe('disputing a credit', () => {
  async function proposed(f: Fixture) {
    const id = await made(f);
    const url = `${contracts}/${id}`;
    await f.manager.post(`${url}/kpis`).send(kpi()).expect(201);
    const job = await raise(f.manager, f.site.id);
    await setFix(job.id, last, 10, 12);
    const card = (await f.manager.post(`${url}/scorecards/${last}/finalise`).send({}).expect(201)).body;
    return { url, deduction: card.deductions[0] as { id: string; amountMinor: number; disputeUntil: string } };
  }

  it('agrees a credit, or disputes it within the window and resolves it', async () => {
    const f = await fixture();
    try {
      const { url, deduction } = await proposed(f);
      const one = `${url}/deductions/${deduction.id}`;
      // Ten working days from today.
      expect(deduction.disputeUntil > today).toBe(true);
      await f.manager.post(`${one}/resolve`).send({ outcome: 'upheld', note: 'x' }).expect(422);
      await f.manager.post(`${one}/dispute`).send({}).expect(400);
      const disputed = (await f.manager.post(`${one}/dispute`).send({ note: 'Access was refused' }).expect(201)).body;
      expect(disputed).toMatchObject({ status: 'disputed', disputeNote: 'Access was refused', canDispute: false });
      await f.manager.post(`${one}/dispute`).send({ note: 'again' }).expect(422);
      await f.manager.post(`${one}/agree`).send({}).expect(422);
      await f.manager.post(`${one}/resolve`).send({ outcome: 'reduced', note: 'x' }).expect(400);
      await f.manager
        .post(`${one}/resolve`)
        .send({ outcome: 'reduced', amountMinor: deduction.amountMinor, note: 'x' })
        .expect(422);
      await f.manager.post(`${one}/resolve`).send({ outcome: 'waived', amountMinor: 5, note: 'x' }).expect(400);
      const reduced = (
        await f.manager
          .post(`${one}/resolve`)
          .send({ outcome: 'reduced', amountMinor: 10_000, note: 'Half the delay was ours' })
          .expect(201)
      ).body;
      expect(reduced).toMatchObject({
        status: 'reduced',
        finalAmountMinor: 10_000,
        resolutionNote: 'Half the delay was ours',
      });
      await f.manager.post(`${one}/resolve`).send({ outcome: 'waived', note: 'x' }).expect(422);
      await f.finance.post(`${one}/dispute`).send({ note: 'x' }).expect(403);
      await f.outsider.post(`${one}/agree`).send({}).expect(404);
    } finally {
      await f.cleanup();
    }
  });

  it('agrees a credit as it stands, and lets the window close', async () => {
    const f = await fixture();
    try {
      const { url, deduction } = await proposed(f);
      const agreed = (await f.manager.post(`${url}/deductions/${deduction.id}/agree`).send({}).expect(201)).body;
      expect(agreed).toMatchObject({ status: 'agreed', finalAmountMinor: deduction.amountMinor });
      await f.manager.post(`${url}/deductions/${deduction.id}/dispute`).send({ note: 'x' }).expect(422);
    } finally {
      await f.cleanup();
    }
    const g = await fixture();
    try {
      const { url, deduction } = await proposed(g);
      await owner.contractDeduction.update({
        where: { id: deduction.id },
        data: { disputeUntil: new Date(`${addDays(today, -1)}T00:00:00Z`) },
      });
      const res = await g.manager
        .post(`${url}/deductions/${deduction.id}/dispute`)
        .send({ note: 'Too late' })
        .expect(422);
      expect(res.body.message).toMatch(/time to dispute this credit ended/);
      expect((await g.manager.get(`${url}/deductions`).expect(200)).body[0]).toMatchObject({
        status: 'proposed',
        canDispute: false,
      });
    } finally {
      await g.cleanup();
    }
  });

  it('records each step in the audit log', async () => {
    const f = await fixture();
    try {
      const { url, deduction } = await proposed(f);
      await f.manager.post(`${url}/deductions/${deduction.id}/dispute`).send({ note: 'No access' }).expect(201);
      await f.manager
        .post(`${url}/deductions/${deduction.id}/resolve`)
        .send({ outcome: 'waived', note: 'Agreed' })
        .expect(201);
      const actions = (
        await withTenant(db, f.tenant.id, (tx) =>
          tx.auditEvent.findMany({
            where: { tenantId: f.tenant.id, action: { startsWith: 'contract.' } },
            orderBy: { createdAt: 'asc' },
          }),
        )
      ).map((event) => event.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          'contract.kpi_add',
          'contract.scorecard_finalise',
          'contract.deduction_dispute',
          'contract.deduction_resolve',
        ]),
      );
    } finally {
      await f.cleanup();
    }
  });
});

/** A time on a day, as an instant, for a due date in the future. */
function addDaysAt(day: string, days: number) {
  return new Date(`${addDays(day, days)}T12:00:00Z`);
}
