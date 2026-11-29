import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { PrismaClient, withTenant } from '@fmstead/db';
import { addDays, localDate } from '@fmstead/shared';
import { scanCompliance } from '../src/jobs/compliance-alerts';

const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
afterAll(async () => {
  await owner.$disconnect();
  await db.$disconnect();
});

const date = (value: string) => new Date(value + 'T00:00:00Z');

/** An organisation with one site and one account responsible for its requirements. */
async function organisation(plan: string) {
  const tenant = await owner.tenant.create({ data: { slug: `comp-${randomUUID()}`, name: 'Compliance Ltd', plan } });
  const where = { tenantId: tenant.id };
  const account = await owner.account.create({
    data: { name: 'Responsible', email: randomUUID() + '@test.example', passwordHash: 'fixture' },
  });
  await owner.role.create({
    data: {
      ...where,
      key: 'fm_manager',
      name: 'Manager',
      permissions: ['compliance.read', 'compliance.manage'],
      scope: 'all',
    },
  });
  const person = await owner.membership.create({
    data: { ...where, role: 'fm_manager', licence: 'full', accountId: account.id },
  });
  const site = await owner.location.create({ data: { ...where, code: 'MAIN', name: 'Main site', kind: 'site' } });
  await owner.locationPath.create({ data: { ...where, ancestorId: site.id, descendantId: site.id } });
  const type = await owner.complianceType.create({
    data: { ...where, name: 'Gas safety', discipline: 'Gas', frequencyMonths: 12, warnDays: 30 },
  });
  const cleanup = async () => {
    await owner.outboxMessage.deleteMany({ where });
    await owner.notification.deleteMany({ where });
    await owner.auditEvent.deleteMany({ where });
    await owner.workOrder.deleteMany({ where });
    await owner.complianceRemedial.deleteMany({ where });
    await owner.complianceCertificate.deleteMany({ where });
    await owner.complianceRequirement.deleteMany({ where });
    await owner.complianceType.deleteMany({ where });
    await owner.location.deleteMany({ where });
    await owner.membership.deleteMany({ where });
    await owner.role.deleteMany({ where });
    await owner.numberSequence.deleteMany({ where });
    await owner.tenant.delete({ where: { id: tenant.id } });
    await owner.account.delete({ where: { id: account.id } });
  };
  return { tenant, where, site, type, person, cleanup };
}

const today = () => localDate(new Date(), 'Europe/London');

it('warns the person responsible and books one job for a check that is due soon, once, and not for one in date', async () => {
  const o = await organisation('professional');
  try {
    const soon = await owner.complianceRequirement.create({
      data: {
        ...o.where,
        typeId: o.type.id,
        locationId: o.site.id,
        responsibleId: o.person.id,
        firstDueOn: date(addDays(today(), 10)),
      },
    });
    // A second requirement with a certificate that is in date for months.
    const fine = await owner.complianceRequirement.create({
      data: { ...o.where, typeId: o.type.id, locationId: o.site.id, firstDueOn: date(addDays(today(), 10)) },
    });
    await owner.complianceCertificate.create({
      data: {
        ...o.where,
        requirementId: fine.id,
        issuedOn: date(today()),
        expiresOn: date(addDays(today(), 300)),
        result: 'pass',
      },
    });
    expect(await scanCompliance(db, o.tenant.id)).toEqual({ alerted: true, created: 1 });
    // The morning run again changes nothing.
    expect(await scanCompliance(db, o.tenant.id)).toEqual({ alerted: true, created: 0 });
    const jobs = await withTenant(db, o.tenant.id, (tx) => tx.workOrder.findMany({}));
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      type: 'compliance',
      status: 'logged',
      priority: 3,
      complianceRequirementId: soon.id,
      title: 'Gas safety · Main site',
    });
    const notices = await withTenant(db, o.tenant.id, (tx) => tx.notification.findMany({}));
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ recipientId: o.person.id, title: 'Compliance check due soon' });
  } finally {
    await o.cleanup();
  }
});

it('raises an overdue check at a higher priority, announces it again as overdue, and waits while a job is open', async () => {
  const o = await organisation('professional');
  try {
    const req = await owner.complianceRequirement.create({
      data: {
        ...o.where,
        typeId: o.type.id,
        locationId: o.site.id,
        responsibleId: o.person.id,
        firstDueOn: date(addDays(today(), 10)),
      },
    });
    await scanCompliance(db, o.tenant.id);
    // Twenty days on, the check is overdue. The open job stands for it, so no second job is raised.
    const later = new Date(Date.now() + 20 * 86_400_000);
    expect(await scanCompliance(db, o.tenant.id, later)).toEqual({ alerted: true, created: 0 });
    const titles = await withTenant(db, o.tenant.id, (tx) =>
      tx.notification.findMany({ orderBy: { createdAt: 'asc' } }),
    );
    expect(titles.map((n) => n.title).sort()).toEqual(['Compliance check due soon', 'Compliance check overdue']);
    // Once the job is finished and still no certificate exists, the same due day is not raised again.
    await owner.workOrder.updateMany({ where: o.where, data: { status: 'closed' } });
    expect(await scanCompliance(db, o.tenant.id, later)).toEqual({ alerted: true, created: 0 });
    // A new requirement already overdue is raised at priority 2.
    await owner.complianceRequirement.update({ where: { id: req.id }, data: { active: false } });
    const late = await owner.complianceRequirement.create({
      data: { ...o.where, typeId: o.type.id, locationId: o.site.id, firstDueOn: date(addDays(today(), -5)) },
    });
    expect(await scanCompliance(db, o.tenant.id)).toEqual({ alerted: true, created: 1 });
    const job = await withTenant(db, o.tenant.id, (tx) =>
      tx.workOrder.findFirstOrThrow({ where: { complianceRequirementId: late.id } }),
    );
    expect(job.priority).toBe(2);
  } finally {
    await o.cleanup();
  }
});

it('does nothing for not-applicable requirements, for a plan without compliance, and never reaches another organisation', async () => {
  const o = await organisation('professional');
  const free = await organisation('free');
  const other = await organisation('professional');
  try {
    await owner.complianceRequirement.create({
      data: {
        ...o.where,
        typeId: o.type.id,
        locationId: o.site.id,
        notApplicable: true,
        notApplicableWhy: 'No gas supply',
      },
    });
    await owner.complianceRequirement.create({
      data: { ...free.where, typeId: free.type.id, locationId: free.site.id, firstDueOn: date(addDays(today(), -1)) },
    });
    await owner.complianceRequirement.create({
      data: {
        ...other.where,
        typeId: other.type.id,
        locationId: other.site.id,
        firstDueOn: date(addDays(today(), -1)),
      },
    });
    expect(await scanCompliance(db, o.tenant.id)).toEqual({ alerted: true, created: 0 });
    expect(await scanCompliance(db, free.tenant.id)).toEqual({ alerted: false, created: 0 });
    for (const id of [o.tenant.id, free.tenant.id, other.tenant.id].slice(0, 2))
      expect(await withTenant(db, id, (tx) => tx.workOrder.count())).toBe(0);
    // Scanning the other organisation raises its own job only.
    expect(await scanCompliance(db, other.tenant.id)).toEqual({ alerted: true, created: 1 });
    expect(await withTenant(db, o.tenant.id, (tx) => tx.workOrder.count())).toBe(0);
  } finally {
    await o.cleanup();
    await free.cleanup();
    await other.cleanup();
  }
});

it('waits for the warning window on a first check, and does not raise an undated one again after its job closes', async () => {
  const o = await organisation('professional');
  try {
    // First check due in a year with a 30-day warning window: nothing yet.
    await owner.complianceRequirement.create({
      data: {
        ...o.where,
        typeId: o.type.id,
        locationId: o.site.id,
        responsibleId: o.person.id,
        firstDueOn: date(addDays(today(), 365)),
      },
    });
    expect(await scanCompliance(db, o.tenant.id)).toEqual({ alerted: true, created: 0 });
    expect(await withTenant(db, o.tenant.id, (tx) => tx.notification.count())).toBe(0);
    // A requirement with no date at all is overdue, raised once, and stays quiet after its job is closed.
    await owner.complianceRequirement.deleteMany({ where: o.where });
    await owner.complianceRequirement.create({
      data: { ...o.where, typeId: o.type.id, locationId: o.site.id, responsibleId: o.person.id },
    });
    expect(await scanCompliance(db, o.tenant.id)).toEqual({ alerted: true, created: 1 });
    await owner.workOrder.updateMany({ where: o.where, data: { status: 'closed' } });
    const tomorrow = new Date(Date.now() + 86_400_000);
    expect(await scanCompliance(db, o.tenant.id, tomorrow)).toEqual({ alerted: true, created: 0 });
  } finally {
    await o.cleanup();
  }
});

it('does not tell a named person who cannot see the place', async () => {
  const o = await organisation('professional');
  let accountId: string | undefined;
  try {
    const account = await owner.account.create({
      data: { name: 'Elsewhere', email: randomUUID() + '@test.example', passwordHash: 'fixture' },
    });
    await owner.role.create({
      data: { ...o.where, key: 'viewer', name: 'Viewer', permissions: ['compliance.read'], scope: 'assigned_sites' },
    });
    accountId = account.id;
    const other = await owner.membership.create({
      data: { ...o.where, role: 'viewer', licence: 'full', accountId: account.id, locationScoped: true },
    });
    await owner.complianceRequirement.create({
      data: {
        ...o.where,
        typeId: o.type.id,
        locationId: o.site.id,
        responsibleId: other.id,
        firstDueOn: date(addDays(today(), 5)),
      },
    });
    await scanCompliance(db, o.tenant.id);
    expect(await withTenant(db, o.tenant.id, (tx) => tx.notification.count())).toBe(0);
  } finally {
    await o.cleanup();
    if (accountId) await owner.account.delete({ where: { id: accountId } });
  }
});
