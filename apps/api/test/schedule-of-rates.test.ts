import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { addDays, adjustedRateMinor, localDate, parseSorRate } from '@fmstead/shared';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = ownerDb();
const today = localDate(new Date(), 'Europe/London');
const sor = '/api/sor';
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

async function fixture(plan = 'professional') {
  const mine = await createTestTenant(db, plan);
  const other = await createTestTenant(db, plan);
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

const library = (overrides: Record<string, unknown> = {}) => ({
  name: 'NHF 2026',
  source: 'nhf',
  edition: '7th edition',
  ...overrides,
});
const item = (overrides: Record<string, unknown> = {}) => ({
  code: 'A101',
  description: 'Replace a tap washer',
  unit: 'each',
  rateMinor: 4890,
  costKind: 'subcontract',
  ...overrides,
});

async function stocked(f: Fixture, overrides: Record<string, unknown> = {}) {
  const made = (await f.manager.post(`${sor}/libraries`).send(library(overrides)).expect(201)).body as { id: string };
  const added = (await f.manager.post(`${sor}/libraries/${made.id}/items`).send(item()).expect(201)).body as {
    id: string;
  };
  return { libraryId: made.id, itemId: added.id };
}

const raise = async (f: Fixture, locationId: string) =>
  (
    await f.manager
      .post(jobs)
      .send({
        submissionId: randomUUID(),
        title: 'Dripping tap',
        description: 'Kitchen tap drips.',
        locationId,
        impact: 2,
        urgency: 2,
      })
      .expect(201)
  ).body as { id: string };

/** A client contract covering the main site that prices from a schedule, with an uplift of 10%. */
async function priced(f: Fixture, libraryId: string, adjustmentBps = 1000) {
  const made = (
    await f.manager
      .post(contracts)
      .send({
        name: 'Total FM',
        kind: 'client',
        counterparty: 'Riverside Academy Trust',
        status: 'active',
        startsOn: addDays(today, -100),
        endsOn: addDays(today, 500),
        annualValueMinor: 12_000_000,
      })
      .expect(201)
  ).body;
  const placed = (
    await f.manager
      .put(`${contracts}/${made.id}/locations`)
      .send({ version: made.version, locationIds: [f.site.id] })
      .expect(200)
  ).body;
  // Service levels make the contract the one that governs jobs at its places.
  const withLevels = (
    await f.manager
      .put(`${contracts}/${made.id}/service-levels`)
      .send({
        version: placed.version,
        rows: [{ priority: 3, respondMinutes: 60, attendMinutes: 120, fixMinutes: 600, businessHours: false }],
      })
      .expect(200)
  ).body;
  return (
    await f.manager
      .put(`${contracts}/${made.id}/rates`)
      .send({ version: withLevels.version, libraryId, adjustmentBps })
      .expect(200)
  ).body as { id: string; version: number };
}

describe('schedules of rates', () => {
  it('keeps schedules with a source, edition and currency, each name once', async () => {
    const f = await fixture();
    try {
      const url = `${sor}/libraries`;
      const made = (await f.manager.post(url).send(library()).expect(201)).body;
      expect(made.version).toBe(1);
      await f.manager.post(url).send(library()).expect(409);
      await f.manager
        .post(url)
        .send(library({ name: '' }))
        .expect(400);
      await f.manager
        .post(url)
        .send(library({ source: 'sfg20' }))
        .expect(400);
      await f.manager
        .post(url)
        .send(library({ name: 'Euro', currency: 'euros' }))
        .expect(400);
      await f.manager
        .post(url)
        .send({ ...library({ name: 'Other' }), tenantId: randomUUID() })
        .expect(400);
      await f.manager
        .post(url)
        .send(library({ name: 'Own rates', source: 'custom', currency: 'eur' }))
        .expect(201);
      const list = (await f.manager.get(url).expect(200)).body;
      expect(list.map(({ name }: { name: string }) => name)).toEqual(['NHF 2026', 'Own rates']);
      expect(list[0]).toMatchObject({
        source: 'nhf',
        edition: '7th edition',
        currency: 'GBP',
        itemCount: 0,
        contractCount: 0,
      });

      const changed = (
        await f.manager
          .put(`${url}/${made.id}`)
          .send({ ...library({ name: 'NHF 2026 (v2)' }), version: 1, active: true })
          .expect(200)
      ).body;
      expect(changed.version).toBe(2);
      await f.manager
        .put(`${url}/${made.id}`)
        .send({ ...library(), version: 1, active: true })
        .expect(409);
      await f.manager
        .put(`${url}/${made.id}`)
        .send({ ...library({ name: 'Own rates' }), version: 2, active: true })
        .expect(409);
      await f.manager
        .put(`${url}/${randomUUID()}`)
        .send({ ...library(), version: 1, active: true })
        .expect(404);
    } finally {
      await f.cleanup();
    }
  });

  it('needs the permission and the plan, and keeps organisations apart', async () => {
    const f = await fixture();
    const starter = await fixture('starter');
    try {
      const { libraryId } = await stocked(f);
      const url = `${sor}/libraries`;
      await f.finance.get(url).expect(200);
      await f.finance
        .post(url)
        .send(library({ name: 'x' }))
        .expect(403);
      await f.tech.get(url).expect(403);
      await f.outsider.get(`${url}/${libraryId}/items`).expect(404);
      await f.outsider
        .post(`${url}/${libraryId}/items`)
        .send(item({ code: 'Z' }))
        .expect(404);
      await f.outsider
        .post(`${url}/${libraryId}/import`)
        .send({ csv: 'code,description,unit,rate\nA,B,C,1' })
        .expect(404);
      expect((await f.outsider.get(url).expect(200)).body).toEqual([]);
      expect((await f.outsider.get(`${sor}/items?q=tap`).expect(200)).body.items).toEqual([]);
      await starter.admin.get(url).expect(403);
      await starter.admin.get(`${sor}/items?q=tap`).expect(403);
    } finally {
      await f.cleanup();
      await starter.cleanup();
    }
  });

  it('holds priced items by code, and finds them by code or words', async () => {
    const f = await fixture();
    try {
      const { libraryId, itemId } = await stocked(f);
      const url = `${sor}/libraries/${libraryId}/items`;
      await f.manager.post(url).send(item()).expect(409);
      await f.manager
        .post(url)
        .send(item({ code: 'B1', rateMinor: -1 }))
        .expect(400);
      await f.manager
        .post(url)
        .send(item({ code: 'B1', rateMinor: 100_000_001 }))
        .expect(400);
      await f.manager
        .post(url)
        .send(item({ code: 'B1', rateMinor: 12.5 }))
        .expect(400);
      await f.manager
        .post(url)
        .send(item({ code: 'B1', costKind: 'gold' }))
        .expect(400);
      await f.manager
        .post(url)
        .send(item({ code: '' }))
        .expect(400);
      await f.manager
        .post(url)
        .send(
          item({
            code: 'B2',
            description: 'Clear a blocked sink',
            unit: 'hour',
            rateMinor: 6500,
            costKind: 'labour',
            trade: 'Plumbing',
          }),
        )
        .expect(201);

      expect(
        (await f.manager.get(url + '?q=sink').expect(200)).body.items.map(({ code }: { code: string }) => code),
      ).toEqual(['B2']);
      expect((await f.manager.get(url + '?q=a101').expect(200)).body.items).toHaveLength(1);
      const page = (await f.manager.get(url + '?limit=1').expect(200)).body;
      expect(page.items).toHaveLength(1);
      expect(page.nextCursor).not.toBeNull();
      expect((await f.manager.get(url + `?limit=1&after=${page.nextCursor}`).expect(200)).body.items).toHaveLength(1);

      const changed = (
        await f.manager
          .put(`${url}/${itemId}`)
          .send({ ...item({ rateMinor: 5000 }), active: true })
          .expect(200)
      ).body;
      expect(changed.rateMinor).toBe(5000);
      await f.manager
        .put(`${url}/${itemId}`)
        .send({ ...item({ code: 'B2' }), active: true })
        .expect(409);
      await f.manager
        .put(`${url}/${itemId}`)
        .send({ ...item(), active: false })
        .expect(200);
      // A retired rate is hidden unless asked for, and can't be found for pricing.
      expect((await f.manager.get(url + '?q=tap').expect(200)).body.items).toEqual([]);
      expect((await f.manager.get(url + '?q=tap&retired=1').expect(200)).body.items).toHaveLength(1);
      expect((await f.manager.get(`${sor}/items?q=tap`).expect(200)).body.items).toEqual([]);
      await f.manager
        .put(`${url}/${randomUUID()}`)
        .send({ ...item(), active: true })
        .expect(404);
    } finally {
      await f.cleanup();
    }
  });

  it('stops a currency change once there are rates, and a retirement while a contract uses it', async () => {
    const f = await fixture();
    try {
      const { libraryId } = await stocked(f);
      const put = (overrides: Record<string, unknown>) =>
        f.manager.put(`${sor}/libraries/${libraryId}`).send({ ...library(), version: 1, active: true, ...overrides });
      await put({ currency: 'EUR' }).expect(422);
      const contract = await priced(f, libraryId);
      const res = await put({ active: false }).expect(422);
      expect(res.body.message).toMatch(/contract still prices from this schedule/);
      const list = (await f.manager.get(`${sor}/libraries`).expect(200)).body;
      expect(list[0]).toMatchObject({ itemCount: 1, contractCount: 1 });
      // Ending the contract frees the schedule.
      await f.manager
        .put(`${contracts}/${contract.id}`)
        .send({
          name: 'Total FM',
          kind: 'client',
          counterparty: 'Riverside Academy Trust',
          startsOn: addDays(today, -100),
          version: contract.version,
          status: 'terminated',
        })
        .expect(200);
      await put({ active: false }).expect(200);
    } finally {
      await f.cleanup();
    }
  });
});

describe('a schedule’s currency and its contracts', () => {
  it('keeps the currency of an empty schedule that a contract prices from', async () => {
    const f = await fixture();
    try {
      const made = (await f.manager.post(`${sor}/libraries`).send(library()).expect(201)).body as {
        id: string;
        version: number;
      };
      await priced(f, made.id);
      const res = await f.manager
        .put(`${sor}/libraries/${made.id}`)
        .send({ ...library(), version: made.version, active: true, currency: 'EUR' })
        .expect(422);
      expect(res.body.message).toMatch(/contract prices from this schedule/);
    } finally {
      await f.cleanup();
    }
  });
});

describe('importing a schedule of rates', () => {
  const csv = [
    'Code,Description,Unit,Rate,Trade',
    'A101,Replace a tap washer,each,48.90,Plumbing',
    'B2,"Clear a blocked sink, kitchen",hour,"£1,250.00",Plumbing',
    'C3,Paint a wall,m2,12,',
  ].join('\n');

  it('adds new rates, updates changed ones, and says what it did', async () => {
    const f = await fixture();
    try {
      const { libraryId } = await stocked(f);
      const url = `${sor}/libraries/${libraryId}/import`;
      const dry = (await f.manager.post(url).send({ csv, dryRun: true }).expect(201)).body;
      // A101 is already there, but without a trade, so the file would change it.
      expect(dry).toMatchObject({ created: 2, updated: 1, unchanged: 0, dryRun: true, errors: [] });
      // The dry run saved nothing.
      expect((await f.manager.get(`${sor}/libraries/${libraryId}/items`).expect(200)).body.items).toHaveLength(1);

      const done = (await f.manager.post(url).send({ csv }).expect(201)).body;
      expect(done).toMatchObject({ created: 2, updated: 1, unchanged: 0, dryRun: false });
      const items = (await f.manager.get(`${sor}/libraries/${libraryId}/items`).expect(200)).body.items;
      expect(items.map(({ code, rateMinor }: { code: string; rateMinor: number }) => [code, rateMinor])).toEqual(
        expect.arrayContaining([
          ['A101', 4890],
          ['B2', 125_000],
          ['C3', 1200],
        ]),
      );
      expect(items.find(({ code }: { code: string }) => code === 'B2').description).toBe(
        'Clear a blocked sink, kitchen',
      );

      // A second file with a new rate for one code, and another unchanged.
      const next = (
        await f.manager
          .post(url)
          .send({
            csv: 'code,description,unit,rate,trade\nC3,Paint a wall,m2,13.50,\nA101,Replace a tap washer,each,48.90,Plumbing',
          })
          .expect(201)
      ).body;
      expect(next).toMatchObject({ created: 0, updated: 1, unchanged: 1 });
      const again = (await f.manager.get(`${sor}/libraries/${libraryId}/items?q=C3`).expect(200)).body.items;
      expect(again[0].rateMinor).toBe(1350);

      const events = await withTenant(db, f.tenant.id, (tx) =>
        tx.auditEvent.findMany({ where: { tenantId: f.tenant.id, action: 'sor.import' } }),
      );
      expect(events).toHaveLength(2);
    } finally {
      await f.cleanup();
    }
  });

  it('reports every problem with its line and saves nothing', async () => {
    const f = await fixture();
    try {
      const { libraryId } = await stocked(f);
      const url = `${sor}/libraries/${libraryId}/import`;
      const bad = [
        'code,description,unit,rate,cost_kind',
        'N1,Fine,each,5,parts',
        ',No code,each,5,',
        'N2,Bad rate,each,five,',
        'N3,Bad kind,each,5,gold',
        'N1,A repeat,each,5,',
        'N4,,each,5,',
      ].join('\n');
      const dry = (await f.manager.post(url).send({ csv: bad, dryRun: true }).expect(201)).body;
      expect(dry.errors.map(({ line }: { line: number }) => line)).toEqual([3, 4, 5, 6, 7]);
      expect(dry.errors[3].message).toMatch(/also on line 2/);
      const res = await f.manager.post(url).send({ csv: bad }).expect(422);
      expect(res.body.report.errors).toHaveLength(5);
      expect((await f.manager.get(`${sor}/libraries/${libraryId}/items`).expect(200)).body.items).toHaveLength(1);

      const missing = (await f.manager.post(url).send({ csv: 'code,description\nA,B', dryRun: true }).expect(201)).body;
      expect(missing.errors[0].message).toMatch(/needs these columns: unit, rate/);
      await f.manager.post(url).send({ csv: '' }).expect(400);
      await f.finance.post(url).send({ csv }).expect(403);
    } finally {
      await f.cleanup();
    }
  });

  it('understands the headings spreadsheets use, and rates in pounds', () => {
    expect(parseSorRate('48.90')).toBe(4890);
    expect(parseSorRate('£1,250')).toBe(125_000);
    expect(parseSorRate('12')).toBe(1200);
    expect(parseSorRate('five')).toBeNull();
    expect(parseSorRate('1000001')).toBeNull();
    expect(adjustedRateMinor(4890, 1000)).toBe(5379);
    expect(adjustedRateMinor(4890, -1000)).toBe(4401);
    expect(adjustedRateMinor(4890, 0)).toBe(4890);
  });
});

describe('contracts and jobs priced from a schedule', () => {
  it('chooses a schedule and an adjustment for a contract, in its own currency', async () => {
    const f = await fixture();
    try {
      const { libraryId } = await stocked(f);
      const euro = (
        await f.manager
          .post(`${sor}/libraries`)
          .send(library({ name: 'Euro', currency: 'EUR' }))
          .expect(201)
      ).body;
      const made = (
        await f.manager
          .post(contracts)
          .send({ name: 'C', kind: 'client', counterparty: 'X', status: 'active', startsOn: addDays(today, -10) })
          .expect(201)
      ).body;
      const url = `${contracts}/${made.id}/rates`;
      await f.manager.put(url).send({ version: made.version, libraryId, adjustmentBps: 6000 }).expect(400);
      await f.manager.put(url).send({ version: made.version, libraryId: null, adjustmentBps: 100 }).expect(400);
      await f.manager.put(url).send({ version: made.version, libraryId: euro.id, adjustmentBps: 0 }).expect(422);
      await f.manager.put(url).send({ version: made.version, libraryId: randomUUID(), adjustmentBps: 0 }).expect(422);
      const set = (await f.manager.put(url).send({ version: made.version, libraryId, adjustmentBps: -500 }).expect(200))
        .body;
      expect(set).toMatchObject({ sorLibrary: { id: libraryId, name: 'NHF 2026' }, sorAdjustmentBps: -500 });
      await f.manager.put(url).send({ version: made.version, libraryId, adjustmentBps: 0 }).expect(409);
      const cleared = (
        await f.manager.put(url).send({ version: set.version, libraryId: null, adjustmentBps: 0 }).expect(200)
      ).body;
      expect(cleared).toMatchObject({ sorLibrary: null, sorAdjustmentBps: 0 });
      await f.finance.put(url).send({ version: cleared.version, libraryId, adjustmentBps: 0 }).expect(403);
      await f.outsider.put(url).send({ version: cleared.version, libraryId, adjustmentBps: 0 }).expect(404);
    } finally {
      await f.cleanup();
    }
  });

  it('prices a job from a rate with the contract’s adjustment, and keeps the price as it was', async () => {
    const f = await fixture();
    try {
      const { libraryId, itemId } = await stocked(f);
      await priced(f, libraryId, 1000);
      const job = await raise(f, f.site.id);
      const costs = `${jobs}/${job.id}/costs`;
      // The search shows the schedule's rate and the contract's.
      const found = (await f.manager.get(`${sor}/items?q=tap&jobId=${job.id}`).expect(200)).body;
      expect(found.contractLibraryId).toBe(libraryId);
      expect(found.items[0]).toMatchObject({ code: 'A101', rateMinor: 4890, contractRateMinor: 5379 });

      const body = { sorItemId: itemId, quantityMilli: 2500, incurredOn: today };
      const priced1 = (await f.manager.post(`${costs}/from-sor`).send(body).expect(201)).body;
      // 2.5 at 48.90 plus 10% (53.79 each) is 134.48 (134.475 rounded half up).
      expect(priced1.items[0]).toMatchObject({
        kind: 'subcontract',
        description: 'A101 Replace a tap washer',
        reference: 'A101',
        quantityMilli: 2500,
        unitCostMinor: 5379,
        amountMinor: 13_448,
        sorAdjustmentBps: 1000,
      });
      expect(priced1.totalMinor).toBe(13_448);

      // Changing the rate afterwards does not change the cost already recorded.
      await f.manager
        .put(`${sor}/libraries/${libraryId}/items/${itemId}`)
        .send({ ...item({ rateMinor: 9999 }), active: true })
        .expect(200);
      expect((await f.manager.get(costs).expect(200)).body.items[0]).toMatchObject({
        unitCostMinor: 5379,
        amountMinor: 13_448,
      });

      const events = await withTenant(db, f.tenant.id, (tx) =>
        tx.auditEvent.findMany({ where: { tenantId: f.tenant.id, action: 'work_order_cost.add' } }),
      );
      expect(events[0]!.changes).toMatchObject({ sorCode: 'A101', sorAdjustmentBps: 1000, amountMinor: 13_448 });
    } finally {
      await f.cleanup();
    }
  });

  it('applies no adjustment for a job with no contract, or a different schedule', async () => {
    const f = await fixture();
    try {
      const { libraryId, itemId } = await stocked(f);
      const other = (
        await f.manager
          .post(`${sor}/libraries`)
          .send(library({ name: 'Own' }))
          .expect(201)
      ).body;
      const ownItem = (
        await f.manager
          .post(`${sor}/libraries/${other.id}/items`)
          .send(item({ code: 'Z9' }))
          .expect(201)
      ).body;
      await priced(f, libraryId, 1000);
      const plain = await raise(f, f.annex.id);
      const covered = await raise(f, f.site.id);
      const price = (jobId: string, sorItemId: string) =>
        f.manager.post(`${jobs}/${jobId}/costs/from-sor`).send({ sorItemId, quantityMilli: 1000, incurredOn: today });
      expect((await price(plain.id, itemId).expect(201)).body.items[0]).toMatchObject({
        unitCostMinor: 4890,
        sorAdjustmentBps: 0,
      });
      // The covered job's contract prices from another schedule, so this rate is not adjusted.
      expect((await price(covered.id, ownItem.id).expect(201)).body.items[0]).toMatchObject({
        unitCostMinor: 4890,
        sorAdjustmentBps: 0,
      });
      // With no contract the search covers every schedule.
      expect(
        (await f.manager.get(`${sor}/items?q=a101&jobId=${plain.id}`).expect(200)).body.items[0].contractRateMinor,
      ).toBeUndefined();
    } finally {
      await f.cleanup();
    }
  });

  it('holds a priced cost to the job’s limit and refuses what cannot be priced', async () => {
    const f = await fixture();
    try {
      const { libraryId, itemId } = await stocked(f);
      const job = await raise(f, f.annex.id);
      const url = `${jobs}/${job.id}/costs`;
      const body = { sorItemId: itemId, quantityMilli: 1000, incurredOn: today };
      const fresh = (await f.manager.get(`${jobs}/${job.id}`).expect(200)).body;
      await f.manager.put(`${url}/limit`).send({ version: fresh.version, nteMinor: 4000 }).expect(200);
      const over = await f.manager.post(`${url}/from-sor`).send(body).expect(422);
      expect(over.body.code).toBe('over_nte');
      const allowed = (
        await f.manager
          .post(`${url}/from-sor`)
          .send({ ...body, overNteReason: 'Agreed with the client' })
          .expect(201)
      ).body;
      expect(allowed.items[0]).toMatchObject({ overNte: true, overNteReason: 'Agreed with the client' });

      await f.manager
        .post(`${url}/from-sor`)
        .send({ ...body, quantityMilli: 0 })
        .expect(400);
      await f.manager
        .post(`${url}/from-sor`)
        .send({ ...body, incurredOn: '2999-01-01' })
        .expect(400);
      await f.manager
        .post(`${url}/from-sor`)
        .send({ ...body, sorItemId: randomUUID() })
        .expect(404);
      await f.manager
        .post(`${url}/from-sor`)
        .send({ ...body, tenantId: randomUUID() })
        .expect(400);
      // A rate in another currency can't price a job in pounds.
      const euro = (
        await f.manager
          .post(`${sor}/libraries`)
          .send(library({ name: 'Euro', currency: 'EUR' }))
          .expect(201)
      ).body;
      const euroItem = (
        await f.manager
          .post(`${sor}/libraries/${euro.id}/items`)
          .send(item({ code: 'E1' }))
          .expect(201)
      ).body;
      const mismatch = await f.manager
        .post(`${url}/from-sor`)
        .send({ ...body, sorItemId: euroItem.id })
        .expect(422);
      expect(mismatch.body.message).toMatch(/in EUR and the work order is in GBP/);
      // A retired schedule can't be priced from.
      await f.manager
        .put(`${sor}/libraries/${libraryId}`)
        .send({ ...library(), version: 1, active: false })
        .expect(200);
      await f.manager.post(`${url}/from-sor`).send(body).expect(404);
      // And neither can a closed job.
      await owner.workOrder.update({ where: { id: job.id }, data: { status: 'closed' } });
      await f.manager
        .post(`${url}/from-sor`)
        .send({ ...body, sorItemId: euroItem.id })
        .expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('is for people who can edit jobs and see costs, and never crosses organisations', async () => {
    const f = await fixture();
    try {
      const { itemId } = await stocked(f);
      const job = await raise(f, f.annex.id);
      const body = { sorItemId: itemId, quantityMilli: 1000, incurredOn: today };
      const url = `${jobs}/${job.id}/costs/from-sor`;
      await f.finance.post(url).send(body).expect(403);
      await f.tech.post(url).send(body).expect(403);
      await f.outsider.post(url).send(body).expect(404);
      // Finance can look rates up, though not use them on a job.
      expect((await f.finance.get(`${sor}/items?q=tap`).expect(200)).body.items).toHaveLength(1);
      await f.tech.get(`${sor}/items?q=tap`).expect(403);
    } finally {
      await f.cleanup();
    }
  });
});

describe('imports and codes in detail', () => {
  it('takes a file over 100 kB, up to the advertised size', async () => {
    const f = await fixture();
    try {
      const { libraryId } = await stocked(f);
      const rows = Array.from(
        { length: 3000 },
        (_, index) => `R${index},A fairly ordinary description of the work item ${index},each,${index % 90}.50,Trade`,
      );
      const csv = ['code,description,unit,rate,trade', ...rows].join('\n');
      expect(csv.length).toBeGreaterThan(100_000);
      const report = (
        await f.manager.post(`${sor}/libraries/${libraryId}/import`).send({ csv, dryRun: true }).expect(201)
      ).body;
      expect(report).toMatchObject({ created: 3000, errors: [] });
    } finally {
      await f.cleanup();
    }
  });

  it('reads imported rates with the decimal places of the schedule’s currency', async () => {
    const f = await fixture();
    try {
      const { libraryId } = await stocked(f, { name: 'Tokyo', currency: 'JPY' });
      const url = `${sor}/libraries/${libraryId}/import`;
      await f.manager.post(url).send({ csv: 'code,description,unit,rate\nJ1,Clear a drain,each,"1,250"' }).expect(201);
      const items = (await f.manager.get(`${sor}/libraries/${libraryId}/items?q=J1`).expect(200)).body.items;
      // Yen has no minor unit, so 1,250 is 1,250 and not 125,000.
      expect(items[0].rateMinor).toBe(1250);
      const refused = (
        await f.manager
          .post(url)
          .send({ csv: 'code,description,unit,rate\nJ2,Half a yen,each,12.50', dryRun: true })
          .expect(201)
      ).body;
      expect(refused.errors).toHaveLength(1);
      expect(parseSorRate('12.500', 3)).toBe(12_500);
      expect(parseSorRate('1250', 0)).toBe(1250);
    } finally {
      await f.cleanup();
    }
  });

  it('treats codes that differ only by case as the same code', async () => {
    const f = await fixture();
    try {
      const { libraryId, itemId } = await stocked(f);
      const url = `${sor}/libraries/${libraryId}/items`;
      await f.manager
        .post(url)
        .send(item({ code: 'a101' }))
        .expect(409);
      const other = (
        await f.manager
          .post(url)
          .send(item({ code: 'B1' }))
          .expect(201)
      ).body;
      await f.manager
        .put(`${url}/${other.id}`)
        .send({ ...item({ code: 'a101' }), version: other.version })
        .expect(409);
      // An import matches the existing rate whatever the case, and does not add a second.
      const report = (
        await f.manager
          .post(`${sor}/libraries/${libraryId}/import`)
          .send({ csv: 'code,description,unit,rate\na101,Replace a tap washer,each,60' })
          .expect(201)
      ).body;
      expect(report).toMatchObject({ created: 0, updated: 1 });
      const items = (await f.manager.get(`${url}`).expect(200)).body.items;
      expect(items).toHaveLength(2);
      expect(items.find(({ id }: { id: string }) => id === itemId).rateMinor).toBe(6000);
    } finally {
      await f.cleanup();
    }
  });
});

describe('rates in order, and a contract’s currency', () => {
  it('lists rates by code and pages on from the last one shown', async () => {
    const f = await fixture();
    try {
      const made = (await f.manager.post(`${sor}/libraries`).send(library()).expect(201)).body;
      const url = `${sor}/libraries/${made.id}/items`;
      // Added out of order: the list is by code, not by when each was added.
      for (const code of ['C3', 'A1', 'B2', 'A2']) {
        await f.manager.post(url).send(item({ code })).expect(201);
      }
      const first = (await f.manager.get(`${url}?limit=3`).expect(200)).body;
      expect(first.items.map(({ code }: { code: string }) => code)).toEqual(['A1', 'A2', 'B2']);
      expect(first.nextCursor).not.toBeNull();
      const next = (await f.manager.get(`${url}?limit=3&after=${first.nextCursor}`).expect(200)).body;
      expect(next.items.map(({ code }: { code: string }) => code)).toEqual(['C3']);
      expect(next.nextCursor).toBeNull();
      // A schedule's name is matched without regard to case too.
      await f.manager
        .post(`${sor}/libraries`)
        .send(library({ name: 'nhf 2026' }))
        .expect(409);
    } finally {
      await f.cleanup();
    }
  });

  it('keeps a contract that prices from a schedule in that schedule’s currency', async () => {
    const f = await fixture();
    try {
      const { libraryId } = await stocked(f);
      const contract = await priced(f, libraryId);
      const current = (await f.manager.get(`${contracts}/${contract.id}`).expect(200)).body;
      const edit = (overrides: Record<string, unknown>) => ({
        name: current.name,
        kind: current.kind,
        counterparty: current.counterparty,
        startsOn: current.startsOn,
        endsOn: current.endsOn,
        annualValueMinor: current.annualValueMinor,
        version: current.version,
        status: current.status,
        ...overrides,
      });
      await f.manager
        .put(`${contracts}/${contract.id}`)
        .send(edit({ currency: 'EUR' }))
        .expect(422);
      await f.manager
        .put(`${contracts}/${contract.id}`)
        .send(edit({ currency: 'GBP' }))
        .expect(200);
    } finally {
      await f.cleanup();
    }
  });
});
