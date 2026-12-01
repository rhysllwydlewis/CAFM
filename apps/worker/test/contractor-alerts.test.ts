import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { PrismaClient } from '@fmstead/db';
import { addDays, localDate } from '@fmstead/shared';
import { scanContractors } from '../src/jobs/contractor-alerts';

const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });

afterAll(async () => {
  await owner.$disconnect();
  await db.$disconnect();
});

const today = () => localDate(new Date(), 'Europe/London');
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000);
const date = (value: string) => new Date(`${value}T00:00:00Z`);

/** An organisation with two people who manage contractors and one who does not. */
async function organisation(plan = 'professional') {
  const tenant = await owner.tenant.create({ data: { slug: `ctr-${randomUUID()}`, name: 'Contractors Ltd', plan } });
  const where = { tenantId: tenant.id };
  await owner.role.create({
    data: {
      ...where,
      key: 'fm_manager',
      name: 'Manager',
      permissions: ['contractors.read', 'contractors.manage'],
      scope: 'all',
    },
  });
  await owner.role.create({
    data: { ...where, key: 'technician', name: 'Tech', permissions: ['work_orders.read'], scope: 'own' },
  });
  const accounts = await Promise.all(
    ['first', 'second', 'tech'].map((name) =>
      owner.account.create({ data: { name, email: randomUUID() + '@test.example', passwordHash: 'fixture' } }),
    ),
  );
  await Promise.all(
    accounts.map((account, index) =>
      owner.membership.create({
        data: { ...where, accountId: account.id, role: index === 2 ? 'technician' : 'fm_manager', licence: 'full' },
      }),
    ),
  );
  const contractor = (data: object = {}) =>
    owner.contractor.create({
      data: {
        ...where,
        number: 'CTR-' + randomUUID().slice(0, 8),
        name: 'Liftcare UK',
        status: 'approved',
        trades: [],
        coverage: [],
        ...data,
      } as never,
    });
  const document = (contractorId: string, typeKey: string, expiresOn: string | null) =>
    owner.contractorDocument.create({
      data: { ...where, contractorId, typeKey, label: typeKey, expiresOn: expiresOn ? date(expiresOn) : null },
    });
  const notices = () => owner.notification.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const cleanup = async () => {
    await owner.outboxMessage.deleteMany({ where });
    await owner.notification.deleteMany({ where });
    await owner.auditEvent.deleteMany({ where });
    await owner.contractor.deleteMany({ where });
    await owner.membership.deleteMany({ where });
    await owner.role.deleteMany({ where });
    await owner.tenant.delete({ where: { id: tenant.id } });
    await owner.account.deleteMany({ where: { id: { in: accounts.map(({ id }) => id) } } });
  };
  return { tenant, where, contractor, document, notices, cleanup };
}

it('warns the people who manage contractors as a required document runs out, once per stage', async () => {
  const o = await organisation();
  try {
    const sparks = await o.contractor();
    await o.document(sparks.id, 'public_liability', addDays(today(), 25));
    await o.document(sparks.id, 'employers_liability', addDays(today(), 400));
    expect(await scanContractors(db, o.tenant.id)).toEqual({ scanned: true });
    const first = await o.notices();
    // One document, two people who manage contractors.
    expect(first).toHaveLength(2);
    expect(first[0]).toMatchObject({ title: 'Contractor document running out' });
    expect(first[0]!.body).toContain('Liftcare UK: Public liability insurance runs out in 25 days');
    await scanContractors(db, o.tenant.id);
    await scanContractors(db, o.tenant.id, inDays(1));
    expect(await o.notices()).toHaveLength(2);
    // Nearer, a new stage.
    await scanContractors(db, o.tenant.id, inDays(12));
    expect(await o.notices()).toHaveLength(4);
    // Nothing has changed for the contractor yet.
    expect((await owner.contractor.findUniqueOrThrow({ where: { id: sparks.id } })).status).toBe('approved');
  } finally {
    await o.cleanup();
  }
});

it('warns again when a document’s date is changed and it nears the end once more', async () => {
  const o = await organisation();
  try {
    const sparks = await o.contractor({ requiredDocuments: ['public_liability'] });
    const doc = await o.document(sparks.id, 'public_liability', addDays(today(), 25));
    await scanContractors(db, o.tenant.id);
    expect(await o.notices()).toHaveLength(2);
    // The date is moved, still inside the same stage: the managers are told about the new date.
    await owner.contractorDocument.update({ where: { id: doc.id }, data: { expiresOn: date(addDays(today(), 28)) } });
    await scanContractors(db, o.tenant.id);
    const sent = await o.notices();
    expect(sent).toHaveLength(4);
    expect(sent.some(({ body }) => body.includes('in 28 days'))).toBe(true);
  } finally {
    await o.cleanup();
  }
});

it('suspends a contractor whose insurance has run out, and brings it back when a new one is on file', async () => {
  const o = await organisation();
  try {
    const sparks = await o.contractor();
    await o.document(sparks.id, 'public_liability', addDays(today(), -2));
    await o.document(sparks.id, 'employers_liability', addDays(today(), 300));
    await scanContractors(db, o.tenant.id);
    expect(await owner.contractor.findUniqueOrThrow({ where: { id: sparks.id } })).toMatchObject({
      status: 'suspended',
      suspendedReason: 'insurance',
    });
    const sent = await o.notices();
    expect(sent.filter(({ title }) => title === 'Contractor suspended')).toHaveLength(2);
    expect(sent.some(({ body }) => body.includes('Public liability insurance (expired)'))).toBe(true);
    expect(await owner.auditEvent.count({ where: { ...o.where, action: 'contractor.auto_suspend' } })).toBe(1);
    // Running again says nothing new.
    await scanContractors(db, o.tenant.id);
    expect((await o.notices()).filter(({ title }) => title === 'Contractor suspended')).toHaveLength(2);

    // A renewed certificate brings it back.
    await o.document(sparks.id, 'public_liability', addDays(today(), 365));
    await scanContractors(db, o.tenant.id);
    expect(await owner.contractor.findUniqueOrThrow({ where: { id: sparks.id } })).toMatchObject({
      status: 'approved',
      suspendedReason: null,
    });
    expect((await o.notices()).filter(({ title }) => title === 'Contractor reinstated')).toHaveLength(2);
    expect(await owner.auditEvent.count({ where: { ...o.where, action: 'contractor.auto_reinstate' } })).toBe(1);
  } finally {
    await o.cleanup();
  }
});

it('suspends for an accreditation that has run out, and for a document never supplied', async () => {
  const o = await organisation();
  try {
    const gas = await o.contractor({ name: 'Severn Gas', requiredDocuments: ['gas_safe'] });
    await o.document(gas.id, 'gas_safe', addDays(today(), -1));
    const none = await o.contractor({ name: 'No papers' });
    await scanContractors(db, o.tenant.id);
    expect(await owner.contractor.findUniqueOrThrow({ where: { id: gas.id } })).toMatchObject({
      status: 'suspended',
      suspendedReason: 'accreditation',
    });
    expect(await owner.contractor.findUniqueOrThrow({ where: { id: none.id } })).toMatchObject({
      status: 'suspended',
      suspendedReason: 'insurance',
    });
  } finally {
    await o.cleanup();
  }
});

it('leaves alone a contractor suspended by a person, one still onboarding, one retired and a document that never expires', async () => {
  const o = await organisation();
  try {
    const manual = await o.contractor({
      name: 'Manual',
      status: 'suspended',
      suspendedReason: 'manual',
      suspendedAt: new Date(),
    });
    await o.document(manual.id, 'public_liability', addDays(today(), 400));
    await o.document(manual.id, 'employers_liability', addDays(today(), 400));
    const onboarding = await o.contractor({ name: 'New', status: 'onboarding' });
    const retired = await o.contractor({ name: 'Old', status: 'inactive' });
    const forever = await o.contractor({ name: 'Forever', requiredDocuments: ['chas'] });
    await o.document(forever.id, 'chas', null);
    await scanContractors(db, o.tenant.id);
    const status = async (id: string) => (await owner.contractor.findUniqueOrThrow({ where: { id } })).status;
    expect(await status(manual.id)).toBe('suspended');
    expect(await status(onboarding.id)).toBe('onboarding');
    expect(await status(retired.id)).toBe('inactive');
    expect(await status(forever.id)).toBe('approved');
    expect(await o.notices()).toHaveLength(0);
  } finally {
    await o.cleanup();
  }
});

it('does nothing for a plan without contractors', async () => {
  const o = await organisation('free');
  try {
    const sparks = await o.contractor();
    expect(await scanContractors(db, o.tenant.id)).toEqual({ scanned: false });
    expect((await owner.contractor.findUniqueOrThrow({ where: { id: sparks.id } })).status).toBe('approved');
    expect(await o.notices()).toHaveLength(0);
  } finally {
    await o.cleanup();
  }
});
