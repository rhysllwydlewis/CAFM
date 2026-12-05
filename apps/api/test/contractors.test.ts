import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { addDays, localDate } from '@fmstead/shared';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = ownerDb();
const url = '/api/contractors';
const jobs = '/api/work-orders';
const today = localDate(new Date(), 'Europe/London');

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
    auditor: await createTestAccount(db, [mine.tenant.id], undefined, 'auditor'),
    outsider: await createTestAccount(db, [other.tenant.id], undefined, 'super_user'),
  };
  const spare = [
    await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
  ];
  const logIn = async ({ email, password }: { email: string; password: string }) =>
    (await signIn(app, email, password)).agent;
  const [admin, manager, finance, tech, auditor, outsider] = await Promise.all(Object.values(accounts).map(logIn));
  const site = (await admin!.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201))
    .body;
  const cleanup = async () => {
    await mine.cleanup();
    await other.cleanup();
    for (const account of spare) await account.cleanup().catch(() => undefined);
  };
  return {
    tenant: mine.tenant,
    other: other.tenant,
    admin: admin!,
    manager: manager!,
    finance: finance!,
    tech: tech!,
    auditor: auditor!,
    outsider: outsider!,
    spare,
    managerMembership: accounts.manager.memberships[0]!,
    site,
    cleanup,
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

const company = (overrides: Record<string, unknown> = {}) => ({
  name: 'Sparks Electrical Ltd',
  trades: ['Electrical', 'EICR'],
  coverage: ['South Wales'],
  contactName: 'Dan Rees',
  contactEmail: 'service@sparks.example',
  contactPhone: '0117 400 2200',
  rateDayMinor: 6800,
  rateOutOfHoursMinor: 10200,
  paymentTermsDays: 30,
  ...overrides,
});

const create = async (f: Fixture, overrides: Record<string, unknown> = {}) =>
  (await f.manager.post(url).send(company(overrides)).expect(201)).body as { id: string; version: number } & Record<
    string,
    unknown
  >;
/** A contractor with no documents it must hold, so its approval and jobs are not the subject. */
const make = (f: Fixture, overrides: Record<string, unknown> = {}) =>
  create(f, { requiredDocuments: [], ...overrides });

const approve = async (f: Fixture, made: { id: string; version: number }) =>
  (await f.manager.post(`${url}/${made.id}/approve`).send({ version: made.version, note: 'Checked' }).expect(201))
    .body as { id: string; version: number };

describe('contractor companies', () => {
  it('adds a contractor, numbers it, tidies its lists and keeps each name once', async () => {
    const f = await fixture();
    try {
      const made = await make(f, { trades: [' Electrical ', 'electrical', 'EICR', ''], preferred: true });
      expect(made).toMatchObject({
        number: 'CTR-0001',
        name: 'Sparks Electrical Ltd',
        status: 'onboarding',
        trades: ['Electrical', 'EICR'],
        preferred: true,
        currency: 'GBP',
        version: 1,
        hasBanking: false,
        users: [],
        openJobs: 0,
      });
      expect((await make(f, { name: 'Severn Gas Services' })).number).toBe('CTR-0002');
      await f.manager
        .post(url)
        .send(company({ name: 'sparks electrical ltd' }))
        .expect(409);
      await f.manager
        .post(url)
        .send(company({ name: '' }))
        .expect(400);
      await f.manager
        .post(url)
        .send(company({ contactEmail: 'not-an-email' }))
        .expect(400);
      await f.manager
        .post(url)
        .send(company({ rateDayMinor: -1 }))
        .expect(400);
      await f.manager
        .post(url)
        .send(company({ rateDayMinor: 6.5 }))
        .expect(400);
      await f.manager
        .post(url)
        .send(company({ paymentTermsDays: 400 }))
        .expect(400);
      await f.manager
        .post(url)
        .send({ ...company(), tenantId: randomUUID() })
        .expect(400);
    } finally {
      await f.cleanup();
    }
  });

  it('changes details against the version, and lists with filters', async () => {
    const f = await fixture();
    try {
      const sparks = await make(f);
      const gas = await make(f, {
        name: 'Severn Gas Services',
        trades: ['Gas'],
        coverage: ['Bristol'],
        preferred: true,
      });
      const changed = (
        await f.manager
          .put(`${url}/${sparks.id}`)
          .send({ ...company({ name: 'Sparks Electrical', notes: 'Good' }), version: sparks.version })
          .expect(200)
      ).body;
      expect(changed).toMatchObject({ name: 'Sparks Electrical', notes: 'Good', version: 2 });
      await f.manager
        .put(`${url}/${sparks.id}`)
        .send({ ...company(), version: sparks.version })
        .expect(409);
      await f.manager
        .put(`${url}/${sparks.id}`)
        .send({ ...company({ name: 'SEVERN gas services' }), version: 2 })
        .expect(409);

      const all = (await f.manager.get(url).expect(200)).body;
      expect(all.items.map(({ name }: { name: string }) => name)).toEqual(['Severn Gas Services', 'Sparks Electrical']);
      expect(all.trades).toEqual(['EICR', 'Electrical', 'Gas']);
      expect(all.areas).toEqual(['Bristol', 'South Wales']);
      expect(all.counts).toEqual({ onboarding: 2, approved: 0, suspended: 0, inactive: 0 });
      const filtered = async (query: string) =>
        ((await f.manager.get(`${url}?${query}`).expect(200)).body.items as { id: string }[]).map(({ id }) => id);
      expect(await filtered('trade=Gas')).toEqual([gas.id]);
      expect(await filtered('area=South%20Wales')).toEqual([sparks.id]);
      expect(await filtered('preferred=1')).toEqual([gas.id]);
      expect(await filtered('q=sever')).toEqual([gas.id]);
      // Words in a trade match any part of it, ignoring case.
      expect(await filtered('q=ELEC')).toEqual([sparks.id]);
      expect(await filtered('q=eic')).toEqual([sparks.id]);
      expect(await filtered('q=CTR-0002')).toEqual([gas.id]);
      expect(await filtered('status=approved')).toEqual([]);
    } finally {
      await f.cleanup();
    }
  });

  it('moves a contractor through approval, suspension and retirement, saying why', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      const note = { note: 'Reason' };
      // Not until approved.
      await f.manager
        .post(`${url}/${made.id}/suspend`)
        .send({ version: 1, ...note })
        .expect(422);
      await f.manager.post(`${url}/${made.id}/approve`).send({ version: 1 }).expect(400);
      await f.manager
        .post(`${url}/${made.id}/approve`)
        .send({ version: 7, ...note })
        .expect(409);
      const approved = await approve(f, made);
      expect(approved).toMatchObject({ status: 'approved', version: 2 });
      await f.manager
        .post(`${url}/${made.id}/approve`)
        .send({ version: 2, ...note })
        .expect(422);
      const suspended = (
        await f.manager
          .post(`${url}/${made.id}/suspend`)
          .send({ version: 2, ...note })
          .expect(201)
      ).body;
      expect(suspended).toMatchObject({ status: 'suspended', suspendedReason: 'manual', version: 3 });
      expect(suspended.suspendedAt).toEqual(expect.any(String));
      const back = (
        await f.manager
          .post(`${url}/${made.id}/reinstate`)
          .send({ version: 3, ...note })
          .expect(201)
      ).body;
      expect(back).toMatchObject({ status: 'approved', suspendedReason: null, suspendedAt: null });
      const gone = (
        await f.manager
          .post(`${url}/${made.id}/deactivate`)
          .send({ version: 4, ...note })
          .expect(201)
      ).body;
      expect(gone.status).toBe('inactive');
      // An inactive one can be approved again.
      expect(
        (
          await f.manager
            .post(`${url}/${made.id}/approve`)
            .send({ version: 5, ...note })
            .expect(201)
        ).body.status,
      ).toBe('approved');
      const events = await withTenant(db, f.tenant.id, (tx) =>
        tx.auditEvent.findMany({ where: { tenantId: f.tenant.id, entityId: made.id }, orderBy: { createdAt: 'asc' } }),
      );
      expect(events.map(({ action }) => action)).toEqual([
        'contractor.create',
        'contractor.approve',
        'contractor.suspend',
        'contractor.reinstate',
        'contractor.deactivate',
        'contractor.approve',
      ]);
    } finally {
      await f.cleanup();
    }
  });

  it('is for the people whose role allows it, and the plan that includes it', async () => {
    const f = await fixture();
    const free = await fixture('free');
    try {
      const made = await make(f);
      await f.finance.get(url).expect(200);
      await f.auditor.get(`${url}/${made.id}`).expect(200);
      await f.finance
        .post(url)
        .send(company({ name: 'Other' }))
        .expect(403);
      await f.auditor
        .post(url)
        .send(company({ name: 'Other' }))
        .expect(403);
      await f.tech.get(url).expect(403);
      await f.tech.get(`${url}/${made.id}`).expect(403);
      await f.finance.post(`${url}/${made.id}/approve`).send({ version: 1, note: 'x' }).expect(403);
      await f.finance.put(`${url}/${made.id}/users`).send({ membershipIds: [] }).expect(403);
      const res = await free.admin.get(url).expect(403);
      expect(res.body).toMatchObject({ code: 'feature_locked', feature: 'contractors' });
      await free.admin.post(url).send(company()).expect(403);
    } finally {
      await f.cleanup();
      await free.cleanup();
    }
  });

  it('keeps organisations apart', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      const mine = `${url}/${made.id}`;
      await f.outsider.get(mine).expect(404);
      await f.outsider
        .put(mine)
        .send({ ...company(), version: 1 })
        .expect(404);
      await f.outsider.post(`${mine}/approve`).send({ version: 1, note: 'x' }).expect(404);
      await f.outsider.put(`${mine}/banking`).send({ accountName: 'A', accountNumber: '12345678' }).expect(404);
      await f.outsider.get(`${mine}/banking`).expect(404);
      await f.outsider.put(`${mine}/users`).send({ membershipIds: [] }).expect(404);
      expect((await f.outsider.get(url).expect(200)).body.items).toEqual([]);
      // The same name in another organisation is not a clash.
      await f.outsider.post(url).send(company()).expect(201);
    } finally {
      await f.cleanup();
    }
  });
});

describe('banking details', () => {
  it('are kept encrypted, shown only to people allowed to see them, and every view is recorded', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      const banking = `${url}/${made.id}/banking`;
      const details = { accountName: 'Sparks Electrical Ltd', sortCode: '12-34-56', accountNumber: '87654321' };
      await f.manager.put(banking).send(details).expect(403);
      await f.manager.get(banking).expect(403);
      await f.finance.put(banking).send(details).expect(200);
      expect((await f.finance.get(banking).expect(200)).body).toMatchObject({
        accountName: 'Sparks Electrical Ltd',
        sortCode: '123456',
        accountNumber: '87654321',
      });
      // The company's own record says only that details are held.
      expect((await f.manager.get(`${url}/${made.id}`).expect(200)).body).toMatchObject({ hasBanking: true });
      expect(JSON.stringify((await f.manager.get(`${url}/${made.id}`).expect(200)).body)).not.toContain('87654321');
      const row = await owner.contractorBanking.findFirstOrThrow({ where: { contractorId: made.id } });
      expect(row.accountLast4).toBe('4321');
      expect(row.detailsCipher).not.toContain('87654321');
      expect(row.detailsCipher).not.toContain('Sparks');
      // Changing them replaces them.
      await f.finance.put(banking).send({ accountName: 'Sparks', accountNumber: '11112222' }).expect(200);
      expect((await f.finance.get(banking).expect(200)).body).toMatchObject({
        sortCode: null,
        accountNumber: '11112222',
      });

      const events = await withTenant(db, f.tenant.id, (tx) =>
        tx.auditEvent.findMany({
          where: { tenantId: f.tenant.id, entityId: made.id, action: { startsWith: 'contractor.banking' } },
          orderBy: { createdAt: 'asc' },
        }),
      );
      expect(events.map(({ action }) => action)).toEqual([
        'contractor.banking_change',
        'contractor.banking_view',
        'contractor.banking_change',
        'contractor.banking_view',
      ]);
      expect(JSON.stringify(events)).not.toMatch(/87654321|11112222|123456/);
      await f.finance.put(banking).send({ accountName: 'A', accountNumber: '12 34' }).expect(400);
      await f.finance.put(banking).send({ accountName: 'A', sortCode: '1234', accountNumber: '12345678' }).expect(400);
    } finally {
      await f.cleanup();
    }
  });

  it('says so when the saved details can no longer be read', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      await f.finance
        .put(`${url}/${made.id}/banking`)
        .send({ accountName: 'A', accountNumber: '12345678' })
        .expect(200);
      await owner.contractorBanking.updateMany({
        where: { contractorId: made.id },
        data: { detailsCipher: 'not.valid.cipher' },
      });
      const res = await f.finance.get(`${url}/${made.id}/banking`).expect(422);
      expect(res.body.message).toContain('Enter them again');
      // They can be replaced.
      await f.finance
        .put(`${url}/${made.id}/banking`)
        .send({ accountName: 'A', accountNumber: '87654321' })
        .expect(200);
      expect((await f.finance.get(`${url}/${made.id}/banking`).expect(200)).body.accountNumber).toBe('87654321');
    } finally {
      await f.cleanup();
    }
  });

  it('has none until set', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      expect((await f.admin.get(`${url}/${made.id}/banking`).expect(200)).body).toEqual({});
    } finally {
      await f.cleanup();
    }
  });
});

describe('the people who work for a contractor', () => {
  it('are members with the contractor role, with one company each', async () => {
    const f = await fixture();
    try {
      const [one, two] = f.spare;
      const sparks = await make(f);
      const gas = await make(f, { name: 'Severn Gas Services' });
      const options = (await f.manager.get(`${url}/user-options`).expect(200)).body;
      expect(options.map(({ membershipId }: { membershipId: string }) => membershipId).sort()).toEqual(
        [one!.memberships[0], two!.memberships[0]].sort(),
      );
      const withOne = (
        await f.manager
          .put(`${url}/${sparks.id}/users`)
          .send({ membershipIds: [one!.memberships[0]] })
          .expect(200)
      ).body;
      expect(withOne.users).toHaveLength(1);
      expect(withOne).toMatchObject({ userCount: 1 });
      // Not while they are with another company, nor someone without the role.
      await f.manager
        .put(`${url}/${gas.id}/users`)
        .send({ membershipIds: [one!.memberships[0]] })
        .expect(409);
      await f.manager
        .put(`${url}/${gas.id}/users`)
        .send({ membershipIds: [f.managerMembership] })
        .expect(422);
      await f.manager
        .put(`${url}/${gas.id}/users`)
        .send({ membershipIds: [randomUUID()] })
        .expect(422);
      await f.manager
        .put(`${url}/${gas.id}/users`)
        .send({ membershipIds: [two!.memberships[0], two!.memberships[0]] })
        .expect(400);
      // Taking them off frees them for the other.
      await f.manager.put(`${url}/${sparks.id}/users`).send({ membershipIds: [] }).expect(200);
      await f.manager
        .put(`${url}/${gas.id}/users`)
        .send({ membershipIds: [one!.memberships[0]] })
        .expect(200);
      expect((await f.manager.get(`${url}/user-options`).expect(200)).body).toHaveLength(1);
    } finally {
      await f.cleanup();
    }
  });
});

describe('sending a job to a contractor from the directory', () => {
  const raise = async (f: Fixture) =>
    (
      await f.manager
        .post(jobs)
        .send({
          submissionId: randomUUID(),
          title: 'Replace pump seal',
          description: 'Pump in the plant room is weeping.',
          locationId: f.site.id,
          impact: 1,
          urgency: 1,
        })
        .expect(201)
    ).body as { id: string; version: number };

  it('needs an approved contractor, uses their contact and links the job to the company', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      const job = await raise(f);
      const send = (body: Record<string, unknown>) => f.manager.post(`${jobs}/${job.id}/contractor`).send(body);
      // Not until approved.
      await send({ version: job.version, contractorId: made.id }).expect(422);
      const approved = await approve(f, made);
      await send({ version: job.version }).expect(400);
      await send({ version: job.version, contractorId: randomUUID() }).expect(404);

      const sent = (await send({ version: job.version, contractorId: made.id }).expect(201)).body;
      expect(sent.assigneeName).toBe('Sparks Electrical Ltd (contractor)');
      const link = await owner.workOrderContractor.findFirstOrThrow({
        where: { workOrderId: job.id, revokedAt: null },
      });
      expect(link).toMatchObject({
        contractorId: made.id,
        name: 'Sparks Electrical Ltd',
        email: 'service@sparks.example',
      });
      expect((await owner.workOrder.findUniqueOrThrow({ where: { id: job.id } })).contractorId).toBe(made.id);
      const detail = (await f.manager.get(`${jobs}/${job.id}`).expect(200)).body;
      expect(detail.contractor.company).toMatchObject({ id: made.id, number: 'CTR-0001' });
      expect((await f.manager.get(`${url}/${made.id}`).expect(200)).body).toMatchObject({ openJobs: 1, totalJobs: 1 });

      // Taking the job back clears the link to the company.
      await f.manager.post(`${jobs}/${job.id}/contractor/withdraw`).send({ version: sent.version }).expect(201);
      expect((await owner.workOrder.findUniqueOrThrow({ where: { id: job.id } })).contractorId).toBeNull();
      expect((await f.manager.get(`${url}/${made.id}`).expect(200)).body).toMatchObject({ openJobs: 0, totalJobs: 0 });

      // A suspended contractor is not given new jobs.
      await f.manager.post(`${url}/${made.id}/suspend`).send({ version: approved.version, note: 'x' }).expect(201);
      const again = (await f.manager.get(`${jobs}/${job.id}`).expect(200)).body;
      await send({ version: again.version, contractorId: made.id }).expect(422);
      // Still possible by name and address, as before.
      await send({ version: again.version, name: 'A. Sparks', email: 'a@sparks.example' }).expect(201);
      expect((await owner.workOrder.findUniqueOrThrow({ where: { id: job.id } })).contractorId).toBeNull();
    } finally {
      await f.cleanup();
    }
  });

  it('asks for an address when the company has none', async () => {
    const f = await fixture();
    try {
      const made = await make(f, { contactEmail: null });
      await approve(f, made);
      const job = await raise(f);
      const send = (body: Record<string, unknown>) => f.manager.post(`${jobs}/${job.id}/contractor`).send(body);
      await send({ version: job.version, contractorId: made.id }).expect(422);
      await send({ version: job.version, contractorId: made.id, email: 'who@sparks.example' }).expect(201);
    } finally {
      await f.cleanup();
    }
  });
});

describe('insurance and accreditation', () => {
  /** A contractor that must hold the standard insurances. */
  const make = (f: Fixture, overrides: Record<string, unknown> = {}) => create(f, overrides);
  const doc = (overrides: Record<string, unknown> = {}) => ({
    typeKey: 'public_liability',
    reference: 'PL-1',
    coverMinor: 1_000_000_000,
    expiresOn: addDays(today, 200),
    ...overrides,
  });
  const addDoc = async (f: Fixture, id: string, overrides: Record<string, unknown> = {}) =>
    (await f.manager.post(`${url}/${id}/documents`).send(doc(overrides)).expect(201)).body;
  /** A contractor holding both required insurances, approved. */
  const ready = async (f: Fixture, overrides: Record<string, unknown> = {}) => {
    const made = await make(f, overrides);
    await addDoc(f, made.id);
    const detail = await addDoc(f, made.id, { typeKey: 'employers_liability', reference: 'EL-1' });
    return { id: made.id, version: detail.version as number };
  };

  it('keeps documents with their dates, says whether each is current, and names its own kinds', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      const detail = await addDoc(f, made.id, { expiresOn: addDays(today, 10) });
      expect(detail.documents).toHaveLength(1);
      expect(detail.documents[0]).toMatchObject({
        typeKey: 'public_liability',
        label: 'Public liability insurance',
        group: 'insurance',
        reference: 'PL-1',
        coverMinor: 1_000_000_000,
        status: 'expiring',
        daysLeft: 10,
        fileCount: 0,
        pendingCheck: false,
      });
      expect(detail.requiredDocuments).toEqual(['public_liability', 'employers_liability']);
      const chas = await addDoc(f, made.id, { typeKey: 'chas', expiresOn: null, coverMinor: null });
      expect(chas.documents.find(({ typeKey }: { typeKey: string }) => typeKey === 'chas')).toMatchObject({
        group: 'accreditation',
        status: 'current',
        daysLeft: null,
      });
      const other = await addDoc(f, made.id, { typeKey: 'other', label: 'Lift competency card' });
      expect(other.documents.some(({ label }: { label: string }) => label === 'Lift competency card')).toBe(true);
      const old = await addDoc(f, made.id, { typeKey: 'niceic', expiresOn: addDays(today, -3) });
      expect(old.documents.find(({ typeKey }: { typeKey: string }) => typeKey === 'niceic')).toMatchObject({
        status: 'expired',
        daysLeft: -3,
      });
      const id = old.documents[0].id as string;
      const changed = (
        await f.manager
          .put(`${url}/${made.id}/documents/${id}`)
          .send(doc({ typeKey: old.documents[0].typeKey, reference: 'NEW', expiresOn: addDays(today, 90) }))
          .expect(200)
      ).body;
      expect(changed.documents.find((d: { id: string }) => d.id === id).reference).toBe('NEW');
      const removed = (await f.manager.delete(`${url}/${made.id}/documents/${id}`).expect(200)).body;
      expect(removed.documents.find((d: { id: string }) => d.id === id)).toBeUndefined();
      await f.manager.delete(`${url}/${made.id}/documents/${randomUUID()}`).expect(404);
      await f.manager.put(`${url}/${made.id}/documents/${randomUUID()}`).send(doc()).expect(404);
      // What it refuses.
      const refused = (body: Record<string, unknown>) =>
        f.manager.post(`${url}/${made.id}/documents`).send(body).expect(400);
      await refused(doc({ typeKey: 'other' }));
      await refused(doc({ typeKey: 'unknown' }));
      await refused(doc({ issuedOn: '2026-05-01', expiresOn: '2026-04-01' }));
      await refused(doc({ expiresOn: '2026-02-30' }));
      await refused(doc({ coverMinor: -1 }));
    } finally {
      await f.cleanup();
    }
  });

  it('is not approved, or reinstated, without current copies of the documents it must hold', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      const approve = (version: number) =>
        f.manager.post(`${url}/${made.id}/approve`).send({ version, note: 'Checked' });
      const none = await approve(1).expect(422);
      expect(none.body.message).toBe(
        'Needs a current public liability insurance and a current employer’s liability insurance.',
      );
      const one = await addDoc(f, made.id);
      expect((await approve(one.version).expect(422)).body.message).toBe(
        'Needs a current employer’s liability insurance.',
      );
      // An expired one doesn't count.
      const two = await addDoc(f, made.id, { typeKey: 'employers_liability', expiresOn: addDays(today, -1) });
      expect(two.problems).toEqual([
        { typeKey: 'employers_liability', label: 'Employer’s liability insurance', problem: 'expired' },
      ]);
      await approve(two.version).expect(422);
      // What it must hold is set per contractor.
      const relaxed = (
        await f.manager
          .put(`${url}/${made.id}`)
          .send({ ...company(), requiredDocuments: ['public_liability'], version: two.version })
          .expect(200)
      ).body;
      expect(relaxed.problems).toEqual([]);
      const approved = (await approve(relaxed.version).expect(201)).body;
      expect(approved.status).toBe('approved');
    } finally {
      await f.cleanup();
    }
  });

  it('suspends an approved contractor the moment a required document goes, and brings it back with a new one', async () => {
    const f = await fixture();
    try {
      const { id, version } = await ready(f);
      await approve(f, { id, version });
      const detail = (await f.manager.get(`${url}/${id}`).expect(200)).body;
      const pl = detail.documents.find(({ typeKey }: { typeKey: string }) => typeKey === 'public_liability');
      // Taking away the only public liability certificate suspends it, for insurance.
      const gone = (await f.manager.delete(`${url}/${id}/documents/${pl.id}`).expect(200)).body;
      expect(gone).toMatchObject({ status: 'suspended', suspendedReason: 'insurance' });
      // Not for an accreditation it needn't hold.
      const renewed = await addDoc(f, id, { reference: 'PL-2' });
      expect(renewed).toMatchObject({ status: 'approved', suspendedReason: null });
      // Changing a document's date to the past does the same.
      const el = renewed.documents.find(({ typeKey }: { typeKey: string }) => typeKey === 'employers_liability');
      const lapsed = (
        await f.manager
          .put(`${url}/${id}/documents/${el.id}`)
          .send(doc({ typeKey: 'employers_liability', expiresOn: addDays(today, -1) }))
          .expect(200)
      ).body;
      expect(lapsed).toMatchObject({ status: 'suspended', suspendedReason: 'insurance' });
      // Suspended by a person, a new document does not bring it back.
      const events = await withTenant(db, f.tenant.id, (tx) =>
        tx.auditEvent.findMany({
          where: { tenantId: f.tenant.id, entityId: id, action: { startsWith: 'contractor.auto' } },
          orderBy: { createdAt: 'asc' },
        }),
      );
      expect(events.map(({ action }) => action)).toEqual([
        'contractor.auto_suspend',
        'contractor.auto_reinstate',
        'contractor.auto_suspend',
      ]);
    } finally {
      await f.cleanup();
    }
  });

  it('leaves a contractor suspended by a person suspended, and will not reinstate one without its documents', async () => {
    const f = await fixture();
    try {
      const { id, version } = await ready(f);
      const approved = await approve(f, { id, version });
      const held = (
        await f.manager.post(`${url}/${id}/suspend`).send({ version: approved.version, note: 'Complaint' }).expect(201)
      ).body;
      const more = await addDoc(f, id, { typeKey: 'chas' });
      expect(more.status).toBe('suspended');
      const el = more.documents.find(({ typeKey }: { typeKey: string }) => typeKey === 'employers_liability');
      const lapsed = (
        await f.manager
          .put(`${url}/${id}/documents/${el.id}`)
          .send(doc({ typeKey: 'employers_liability', expiresOn: addDays(today, -1) }))
          .expect(200)
      ).body;
      expect(lapsed.suspendedReason).toBe('manual');
      const refused = await f.manager
        .post(`${url}/${id}/reinstate`)
        .send({ version: lapsed.version, note: 'Sorted' })
        .expect(422);
      expect(refused.body.message).toContain('employer’s liability');
      void held;
    } finally {
      await f.cleanup();
    }
  });

  it('lists every request for a document, and chases an open one once a day', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      const late = (
        await f.manager
          .post(`${url}/${made.id}/requests`)
          .send({ typeKey: 'chas', dueOn: addDays(today, -3) })
          .expect(201)
      ).body.requests[0];
      await f.manager
        .post(`${url}/${made.id}/requests`)
        .send({ typeKey: 'public_liability', dueOn: addDays(today, 10) })
        .expect(201);
      const all = (await f.auditor.get('/api/document-requests').expect(200)).body;
      expect(all.counts).toEqual({ open: 1, overdue: 1, answered: 0 });
      expect(all.items[0]).toMatchObject({ id: late.id, state: 'overdue', daysOverdue: 3, contractorName: made.name });
      expect(
        (await f.auditor.get('/api/document-requests').query({ state: 'open' }).expect(200)).body.items,
      ).toHaveLength(1);
      await f.auditor.get('/api/document-requests').query({ state: 'nope' }).expect(400);
      // Chasing emails the contact again, is audited, and can't be repeated within a day.
      await f.manager.post(`/api/document-requests/${late.id}/remind`).send({}).expect(201);
      const mail = await owner.outboxMessage.findMany({ where: { tenantId: f.tenant.id, topic: 'email.send' } });
      expect(JSON.stringify(mail)).toContain('Reminder');
      expect(
        await owner.auditEvent.count({
          where: { tenantId: f.tenant.id, action: 'contractor.document_request_remind' },
        }),
      ).toBe(1);
      await f.manager.post(`/api/document-requests/${late.id}/remind`).send({}).expect(409);
      // A person who can only read can't chase, and nobody from another organisation sees or chases anything.
      await f.auditor.post(`/api/document-requests/${late.id}/remind`).send({}).expect(403);
      expect((await f.outsider.get('/api/document-requests').expect(200)).body.items).toEqual([]);
      await f.outsider.post(`/api/document-requests/${late.id}/remind`).send({}).expect(404);
      // An answered request can't be chased.
      await addDoc(f, made.id);
      const answered = (await f.auditor.get('/api/document-requests').expect(200)).body;
      expect(answered.counts.answered).toBeGreaterThan(0);
      const done = answered.items.find(({ state }: { state: string }) => state === 'answered');
      await f.manager.post(`/api/document-requests/${done.id}/remind`).send({}).expect(409);
    } finally {
      await f.cleanup();
    }
  });

  it('asks for a document by email, and is answered when one is added', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      const asked = (
        await f.manager
          .post(`${url}/${made.id}/requests`)
          .send({ typeKey: 'public_liability', note: 'Renewal due', dueOn: addDays(today, 14) })
          .expect(201)
      ).body;
      expect(asked.requests).toHaveLength(1);
      expect(asked.requests[0]).toMatchObject({ label: 'Public liability insurance', fulfilledAt: null });
      const mail = await owner.outboxMessage.findMany({ where: { tenantId: f.tenant.id, topic: 'email.send' } });
      expect(JSON.stringify(mail)).toContain('service@sparks.example');
      expect(JSON.stringify(mail)).toContain('public liability insurance');
      // Adding one answers it.
      const answered = await addDoc(f, made.id);
      expect(answered.requests[0].fulfilledAt).toEqual(expect.any(String));
      // A request that is still open can be withdrawn; an answered one stays.
      const second = (await f.manager.post(`${url}/${made.id}/requests`).send({ typeKey: 'chas' }).expect(201)).body;
      // Asking twice for the same thing is refused while the first is open.
      await f.manager.post(`${url}/${made.id}/requests`).send({ typeKey: 'chas' }).expect(409);
      const open = second.requests.find(({ fulfilledAt }: { fulfilledAt: string | null }) => !fulfilledAt);
      expect((await f.manager.delete(`${url}/${made.id}/requests/${open.id}`).expect(200)).body.requests).toHaveLength(
        1,
      );
      await f.manager.delete(`${url}/${made.id}/requests/${answered.requests[0].id}`).expect(404);
      // Nobody to send it to.
      const mute = await make(f, { name: 'No contact', contactEmail: null });
      await f.manager.post(`${url}/${mute.id}/requests`).send({ typeKey: 'chas' }).expect(422);
      await f.manager.post(`${url}/${made.id}/requests`).send({ typeKey: 'other' }).expect(400);
      await f.finance.post(`${url}/${made.id}/requests`).send({ typeKey: 'chas' }).expect(403);
    } finally {
      await f.cleanup();
    }
  });

  it('shows the directory what to watch and what is wrong', async () => {
    const f = await fixture();
    try {
      const { id, version } = await ready(f);
      const soon = await addDoc(f, id, { expiresOn: addDays(today, 6), reference: 'PL-OLD' });
      const row = async () =>
        (
          (await f.manager.get(url).expect(200)).body.items as { id: string; watch: unknown; problems: unknown[] }[]
        ).find((item) => item.id === id)!;
      // The longer-lasting certificate of a kind is the one that counts.
      expect((await row()).watch).toBeNull();
      await f.manager.delete(`${url}/${id}/documents/${soon.documents[0].id}`).expect(200);
      const detail = (await f.manager.get(`${url}/${id}`).expect(200)).body;
      const pl = detail.documents.find(({ typeKey }: { typeKey: string }) => typeKey === 'public_liability');
      await f.manager
        .put(`${url}/${id}/documents/${pl.id}`)
        .send(doc({ expiresOn: addDays(today, 6) }))
        .expect(200);
      expect((await row()).watch).toMatchObject({
        label: 'Public liability insurance',
        daysLeft: 6,
        status: 'expiring',
      });
      void version;
    } finally {
      await f.cleanup();
    }
  });

  it('keeps the currency while an insurance has its cover recorded', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      const detail = await addDoc(f, made.id);
      const change = (version: number) =>
        f.manager.put(`${url}/${made.id}`).send({ ...company({ currency: 'JPY', requiredDocuments: [] }), version });
      await change(detail.version).expect(422);
      await f.manager
        .put(`${url}/${made.id}/documents/${detail.documents[0].id}`)
        .send(doc({ coverMinor: null }))
        .expect(200);
      await change(detail.version).expect(200);
    } finally {
      await f.cleanup();
    }
  });

  it('keeps the scan of a certificate with the document, for the people who may see it', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      const detail = await addDoc(f, made.id);
      const docId = detail.documents[0].id as string;
      const files = `/api/contractor-documents/${docId}/attachments`;
      const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
      const uploaded = (
        await f.manager
          .put(files)
          .attach('file', pdf, { filename: 'pl.pdf', contentType: 'application/pdf' })
          .expect(200)
      ).body;
      expect(uploaded).toMatchObject({ filename: 'pl.pdf' });
      expect((await f.manager.get(`${url}/${made.id}`).expect(200)).body.documents[0].fileCount).toBe(1);
      await f.finance.get(files).expect(200);
      await f.finance.put(files).attach('file', pdf, { filename: 'x.pdf', contentType: 'application/pdf' }).expect(403);
      await f.tech.get(files).expect(403);
      await f.outsider.get(files).expect(404);
      await f.outsider.get(`${files}/${uploaded.id}`).expect(404);
      await f.finance.delete(`${files}/${uploaded.id}`).expect(403);
      await f.manager.delete(`${files}/${uploaded.id}`).expect(200);
      expect((await f.manager.get(files).expect(200)).body).toEqual([]);
      // Deleting the document takes its scans with it.
      await f.manager
        .put(files)
        .attach('file', pdf, { filename: 'pl.pdf', contentType: 'application/pdf' })
        .expect(200);
      await f.manager.delete(`${url}/${made.id}/documents/${docId}`).expect(200);
      await f.manager.get(files).expect(404);
    } finally {
      await f.cleanup();
    }
  });
});

describe('what review found', () => {
  const raise = async (f: Fixture) =>
    (
      await f.manager
        .post(jobs)
        .send({
          submissionId: randomUUID(),
          title: 'Replace pump seal',
          description: 'Pump in the plant room is weeping.',
          locationId: f.site.id,
          impact: 1,
          urgency: 1,
        })
        .expect(201)
    ).body as { id: string; version: number };

  it('shows a contractor’s jobs only to people who may see jobs', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      await approve(f, made);
      const job = await raise(f);
      await f.manager
        .post(`${jobs}/${job.id}/contractor`)
        .send({ version: job.version, contractorId: made.id })
        .expect(201);
      const seen = (await f.manager.get(`${url}/${made.id}`).expect(200)).body;
      expect(seen).toMatchObject({ openJobs: 1, totalJobs: 1 });
      expect(seen.jobs).toHaveLength(1);
      // The auditor reads contractors but not jobs.
      const audited = (await f.auditor.get(`${url}/${made.id}`).expect(200)).body;
      expect(audited).toMatchObject({ openJobs: 0, totalJobs: 0, jobs: [] });
      const listed = (await f.auditor.get(url).expect(200)).body.items[0];
      expect(listed.openJobs).toBe(0);
    } finally {
      await f.cleanup();
    }
  });

  it('refuses a directory contractor once the plan no longer includes contractors', async () => {
    const f = await fixture('starter');
    try {
      const row = await owner.contractor.create({
        data: {
          tenantId: f.tenant.id,
          number: 'CTR-0001',
          name: 'Sparks Electrical Ltd',
          status: 'approved',
          contactEmail: 'service@sparks.example',
          trades: [],
          coverage: [],
        },
      });
      const job = await raise(f);
      const res = await f.manager
        .post(`${jobs}/${job.id}/contractor`)
        .send({ version: job.version, contractorId: row.id });
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: 'feature_locked', feature: 'contractors' });
      // A name and address still work.
      await f.manager
        .post(`${jobs}/${job.id}/contractor`)
        .send({ version: job.version, name: 'A. Sparks', email: 'a@sparks.example' })
        .expect(201);
    } finally {
      await f.cleanup();
    }
  });

  it('clears the company link when the job is given to a person', async () => {
    const f = await fixture();
    try {
      const made = await make(f);
      await approve(f, made);
      const job = await raise(f);
      const sent = (
        await f.manager
          .post(`${jobs}/${job.id}/contractor`)
          .send({ version: job.version, contractorId: made.id })
          .expect(201)
      ).body;
      expect((await f.manager.get(`${url}/${made.id}`).expect(200)).body.openJobs).toBe(1);
      await f.manager
        .post(`${jobs}/${job.id}/assign`)
        .send({ version: sent.version, assigneeId: f.managerMembership })
        .expect(201);
      expect((await owner.workOrder.findUniqueOrThrow({ where: { id: job.id } })).contractorId).toBeNull();
      expect((await f.manager.get(`${url}/${made.id}`).expect(200)).body.openJobs).toBe(0);
    } finally {
      await f.cleanup();
    }
  });

  it('tells the managers when a document change suspends or reinstates a contractor', async () => {
    const f = await fixture();
    try {
      const made = await make(f, { requiredDocuments: ['public_liability'] });
      const pl = (
        await f.manager
          .post(`${url}/${made.id}/documents`)
          .send({ typeKey: 'public_liability', expiresOn: addDays(today, 90) })
          .expect(201)
      ).body;
      const approved = await approve(f, { id: made.id, version: pl.version });
      void approved;
      const notices = () =>
        owner.notification.findMany({
          where: { tenantId: f.tenant.id },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
      const gone = (await f.manager.delete(`${url}/${made.id}/documents/${pl.documents[0].id}`).expect(200)).body;
      expect(gone.status).toBe('suspended');
      // The manager and the administrator both manage contractors.
      const first = await notices();
      expect(first.filter(({ title }) => title === 'Contractor suspended')).toHaveLength(2);
      await f.manager
        .post(`${url}/${made.id}/documents`)
        .send({ typeKey: 'public_liability', expiresOn: addDays(today, 200) })
        .expect(201);
      const later = await notices();
      expect(later.filter(({ title }) => title === 'Contractor reinstated')).toHaveLength(2);
      expect(await owner.outboxMessage.count({ where: { tenantId: f.tenant.id, topic: 'notification.deliver' } })).toBe(
        4,
      );
    } finally {
      await f.cleanup();
    }
  });

  it('sends a job to a contractor with a long name', async () => {
    const f = await fixture();
    try {
      const name = 'Long and Distinguished Electrical ' + 'Services '.repeat(15);
      expect(name.length).toBeGreaterThan(120);
      const made = await make(f, { name: name.trim().slice(0, 160) });
      await approve(f, made);
      const job = await raise(f);
      await f.manager
        .post(`${jobs}/${job.id}/contractor`)
        .send({ version: job.version, contractorId: made.id })
        .expect(201);
      const link = await owner.workOrderContractor.findFirstOrThrow({ where: { workOrderId: job.id } });
      expect(link.name).toHaveLength(120);
    } finally {
      await f.cleanup();
    }
  });

  it('keeps people already with a contractor when others are added, even if they have since been deactivated', async () => {
    const f = await fixture();
    try {
      const [one, two] = f.spare;
      const made = await make(f);
      await f.manager
        .put(`${url}/${made.id}/users`)
        .send({ membershipIds: [one!.memberships[0]] })
        .expect(200);
      await owner.membership.update({ where: { id: one!.memberships[0]! }, data: { status: 'inactive' } });
      const both = (
        await f.manager
          .put(`${url}/${made.id}/users`)
          .send({ membershipIds: [one!.memberships[0], two!.memberships[0]] })
          .expect(200)
      ).body;
      expect(both.users).toHaveLength(2);
      // And the deactivated one can be removed while the other stays.
      const left = (
        await f.manager
          .put(`${url}/${made.id}/users`)
          .send({ membershipIds: [two!.memberships[0]] })
          .expect(200)
      ).body;
      expect(left.users).toHaveLength(1);
      // A deactivated person can't be newly added.
      await f.manager
        .put(`${url}/${made.id}/users`)
        .send({ membershipIds: [two!.memberships[0], one!.memberships[0]] })
        .expect(422);
    } finally {
      await f.cleanup();
    }
  });
});
