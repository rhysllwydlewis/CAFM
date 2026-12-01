import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = ownerDb();
const url = '/api/contractors';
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

const make = async (f: Fixture, overrides: Record<string, unknown> = {}) =>
  (await f.manager.post(url).send(company(overrides)).expect(201)).body as { id: string; version: number } & Record<
    string,
    unknown
  >;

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
