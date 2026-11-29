import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { dueDays, PrismaClient, seedRoles, withTenant } from '@fmstead/db';
import { addDays, localDate } from '@fmstead/shared';
import { generateInspectionsForTenant } from '../src/jobs/inspection-generate';

const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
afterAll(async () => {
  await owner.$disconnect();
  await db.$disconnect();
});

const today = () => localDate(new Date(), 'Europe/London');
const asDate = (day: string) => new Date(day + 'T00:00:00Z');

/** An organisation with a fire door form and one weekly schedule that started ten days ago. */
async function organisation(plan: string, schedule: Record<string, unknown> = {}) {
  const tenant = await owner.tenant.create({
    data: { slug: `insp-${randomUUID()}`, name: 'Inspection Test Ltd', plan },
  });
  const location = await owner.location.create({
    data: { tenantId: tenant.id, code: 'MAIN', name: 'Main site', kind: 'site' },
  });
  await owner.locationPath.create({
    data: { tenantId: tenant.id, ancestorId: location.id, descendantId: location.id },
  });
  const template = await owner.inspectionTemplate.create({
    data: { tenantId: tenant.id, name: 'Fire doors', sections: [{ title: 'Doors', items: [] }] },
  });
  const row = await owner.inspectionSchedule.create({
    data: {
      tenantId: tenant.id,
      name: 'Weekly doors',
      templateId: template.id,
      locationId: location.id,
      unit: 'week',
      intervalCount: 1,
      startOn: asDate(addDays(today(), -10)),
      leadDays: 7,
      createdById: randomUUID(),
      ...schedule,
    },
  });
  const cleanup = async () => {
    const where = { tenantId: tenant.id };
    await owner.auditEvent.deleteMany({ where });
    await owner.inspection.deleteMany({ where });
    await owner.inspectionSchedule.deleteMany({ where });
    await owner.inspectionTemplate.deleteMany({ where });
    await owner.asset.deleteMany({ where });
    await owner.locationPath.deleteMany({ where });
    await owner.location.deleteMany({ where });
    await owner.numberSequence.deleteMany({ where });
    await owner.tenant.delete({ where: { id: tenant.id } });
  };
  return { tenant, location, template, schedule: row, cleanup };
}

const raised = (tenantId: string) =>
  withTenant(db, tenantId, (tx) => tx.inspection.findMany({ orderBy: { scheduledOn: 'asc' } }));

it('raises the next due inspection within the lead time, once, and never again after it is done or cancelled', async () => {
  const org = await organisation('professional');
  try {
    // Started ten days ago, weekly: due 4 days ahead is the only one from today to the end of the 7 day lead.
    const first = await generateInspectionsForTenant(db, org.tenant.id);
    expect(first).toMatchObject({ created: 1 });
    const rows = await raised(org.tenant.id);
    expect(rows.map((r) => r.scheduledOn!.toISOString().slice(0, 10))).toEqual([addDays(today(), 4)]);
    expect(rows[0]).toMatchObject({ status: 'scheduled', scheduleId: org.schedule.id, templateName: 'Fire doors' });
    // The hourly run goes over the same ground and raises nothing new.
    expect(await generateInspectionsForTenant(db, org.tenant.id)).toMatchObject({ created: 0 });
    // A cancelled inspection is not raised again.
    await owner.inspection.update({ where: { id: rows[0]!.id }, data: { status: 'cancelled' } });
    expect(await generateInspectionsForTenant(db, org.tenant.id)).toMatchObject({ created: 0 });
    expect(await raised(org.tenant.id)).toHaveLength(1);
    // A longer lead reaches the week after.
    await owner.inspectionSchedule.update({ where: { id: org.schedule.id }, data: { leadDays: 14 } });
    expect(await generateInspectionsForTenant(db, org.tenant.id)).toMatchObject({ created: 1 });
    const audited = await owner.auditEvent.count({
      where: { tenantId: org.tenant.id, action: 'inspection.generate' },
    });
    expect(audited).toBe(2);
  } finally {
    await org.cleanup();
  }
});

it('leaves out plans without the module, switched-off schedules, retired forms, ended schedules and suspended organisations', async () => {
  const free = await organisation('free');
  const off = await organisation('professional', { active: false });
  const ended = await organisation('professional', { endsOn: asDate(addDays(today(), -1)) });
  const retired = await organisation('professional');
  const suspended = await organisation('professional');
  try {
    expect(await generateInspectionsForTenant(db, free.tenant.id)).toBeNull();
    for (const org of [off, ended]) {
      expect(await generateInspectionsForTenant(db, org.tenant.id)).toMatchObject({ created: 0 });
    }
    await owner.inspectionTemplate.update({ where: { id: retired.template.id }, data: { active: false } });
    expect(await generateInspectionsForTenant(db, retired.tenant.id)).toMatchObject({ created: 0 });
    await owner.tenant.update({ where: { id: suspended.tenant.id }, data: { status: 'suspended' } });
    expect(await generateInspectionsForTenant(db, suspended.tenant.id)).toBeNull();
    for (const org of [free, off, ended, retired, suspended]) expect(await raised(org.tenant.id)).toHaveLength(0);
  } finally {
    for (const org of [free, off, ended, retired, suspended]) await org.cleanup();
  }
});

it('does not give the work to someone who has left, and skips a decommissioned asset', async () => {
  const org = await organisation('professional');
  await seedRoles(owner, org.tenant.id);
  const account = await owner.account.create({
    data: { email: `${randomUUID()}@example.test`, name: 'Left Person', passwordHash: 'x' },
  });
  try {
    const member = await owner.membership.create({
      data: {
        tenantId: org.tenant.id,
        accountId: account.id,
        role: 'technician',
        licence: 'full',
        status: 'suspended',
      },
    });
    await owner.inspectionSchedule.update({ where: { id: org.schedule.id }, data: { assigneeId: member.id } });
    expect(await generateInspectionsForTenant(db, org.tenant.id)).toMatchObject({ created: 1 });
    expect((await raised(org.tenant.id))[0]!.assigneeId).toBeNull();

    // An active person whose role cannot carry out inspections is not given the work either.
    await owner.membership.update({ where: { id: member.id }, data: { status: 'active', role: 'requester' } });
    await owner.inspection.deleteMany({ where: { tenantId: org.tenant.id } });
    expect(await generateInspectionsForTenant(db, org.tenant.id)).toMatchObject({ created: 1 });
    expect((await raised(org.tenant.id))[0]!.assigneeId).toBeNull();
    // And one who can carry them out is.
    await owner.membership.update({ where: { id: member.id }, data: { role: 'technician' } });
    await owner.inspection.deleteMany({ where: { tenantId: org.tenant.id } });
    expect(await generateInspectionsForTenant(db, org.tenant.id)).toMatchObject({ created: 1 });
    expect((await raised(org.tenant.id))[0]!.assigneeId).toBe(member.id);

    const asset = await owner.asset.create({
      data: {
        tenantId: org.tenant.id,
        locationId: org.location.id,
        number: 'AST-1',
        name: 'Door',
        status: 'decommissioned',
      },
    });
    const other = await owner.inspectionSchedule.create({
      data: {
        tenantId: org.tenant.id,
        name: 'Door only',
        templateId: org.template.id,
        locationId: org.location.id,
        assetId: asset.id,
        unit: 'day',
        intervalCount: 1,
        startOn: asDate(today()),
        createdById: randomUUID(),
      },
    });
    expect(await generateInspectionsForTenant(db, org.tenant.id)).toMatchObject({ created: 0 });
    expect(await raised(org.tenant.id)).toHaveLength(1);
    expect(other.assetId).toBe(asset.id);
  } finally {
    await owner.inspectionSchedule.updateMany({ where: { tenantId: org.tenant.id }, data: { assigneeId: null } });
    await owner.inspection.deleteMany({ where: { tenantId: org.tenant.id } });
    await owner.membership.deleteMany({ where: { tenantId: org.tenant.id } });
    await owner.account.delete({ where: { id: account.id } });
    await owner.role.deleteMany({ where: { tenantId: org.tenant.id } });
    await org.cleanup();
  }
});

it('stops raising inspections for an asset that has moved to another location', async () => {
  const org = await organisation('professional');
  try {
    const elsewhere = await owner.location.create({
      data: { tenantId: org.tenant.id, code: 'OTHER', name: 'Other site', kind: 'site' },
    });
    const asset = await owner.asset.create({
      data: {
        tenantId: org.tenant.id,
        locationId: org.location.id,
        number: 'AST-2',
        name: 'Boiler',
        status: 'in_service',
      },
    });
    await owner.inspectionSchedule.create({
      data: {
        tenantId: org.tenant.id,
        name: 'Boiler',
        templateId: org.template.id,
        locationId: org.location.id,
        assetId: asset.id,
        unit: 'day',
        intervalCount: 1,
        startOn: asDate(today()),
        leadDays: 0,
        createdById: randomUUID(),
      },
    });
    await owner.inspectionSchedule.update({ where: { id: org.schedule.id }, data: { active: false } });
    await owner.asset.update({ where: { id: asset.id }, data: { locationId: elsewhere.id } });
    expect(await generateInspectionsForTenant(db, org.tenant.id)).toMatchObject({ created: 0 });
    await owner.asset.update({ where: { id: asset.id }, data: { locationId: org.location.id } });
    expect(await generateInspectionsForTenant(db, org.tenant.id)).toMatchObject({ created: 1 });
  } finally {
    await owner.inspection.deleteMany({ where: { tenantId: org.tenant.id } });
    await owner.inspectionSchedule.deleteMany({ where: { tenantId: org.tenant.id } });
    await owner.asset.deleteMany({ where: { tenantId: org.tenant.id } });
    await org.cleanup();
  }
});

it('works out due days from the start date, keeps month ends, and caps one run', () => {
  const base = { endsOn: null, unit: 'month' as const, interval: 1 };
  // A schedule that started on the 31st falls on the last day of shorter months, and is back on the 31st after.
  expect(dueDays({ ...base, startOn: '2027-01-31', leadDays: 60 }, '2027-02-01')).toEqual(['2027-02-28', '2027-03-31']);
  // Nothing before today, and nothing after the end date.
  expect(dueDays({ ...base, startOn: '2027-01-10', leadDays: 90, endsOn: '2027-03-10' }, '2027-02-01')).toEqual([
    '2027-02-10',
    '2027-03-10',
  ]);
  // A start date still ahead is the first due day.
  expect(dueDays({ ...base, startOn: '2027-06-01', leadDays: 7 }, '2027-05-28')).toEqual(['2027-06-01']);
  expect(dueDays({ ...base, startOn: '2027-06-01', leadDays: 7 }, '2027-05-20')).toEqual([]);
  // A daily schedule with a long lead raises at most twelve at a time.
  expect(
    dueDays({ endsOn: null, unit: 'day', interval: 1, startOn: '2027-01-01', leadDays: 90 }, '2027-01-01'),
  ).toHaveLength(12);
});
