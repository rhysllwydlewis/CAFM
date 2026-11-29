import type { Queue } from 'bullmq';
import {
  generateComplianceJobs,
  hasAllLocationAccess,
  PPM_TIME_ZONE,
  withTenant,
  type PrismaClient,
  type Tx,
} from '@fmstead/db';
import {
  complianceNeedsAction,
  complianceStatus,
  localDate,
  REMEDIAL_OPEN,
  resolveEntitlements,
  type ComplianceResult,
  type RemedialStatus,
} from '@fmstead/shared';
import { register } from '../handlers';
import type { JobData } from '../index';

const BATCH = 100;
const dayOf = (value: Date) => value.toISOString().slice(0, 10);

/** Early each morning UK time: alerts first, then the jobs booked ahead of due days. Safe to repeat. */
export const COMPLIANCE_SCAN_SCHEDULE = { pattern: '30 6 * * *', tz: 'Europe/London' };

/**
 * Tells the person responsible for each requirement that is due soon or overdue. A requirement with nobody responsible
 * goes to people who manage compliance and can see its place. One notice per person, requirement, due day and
 * state, so a requirement that becomes overdue is announced again and nothing is repeated each day.
 */
async function alertBatch(tx: Tx, tenantId: string, today: string, after?: string) {
  const rows = await tx.complianceRequirement.findMany({
    where: {
      tenantId,
      active: true,
      notApplicable: false,
      type: { active: true },
      location: { status: 'open' },
      OR: [{ assetId: null }, { asset: { status: { not: 'decommissioned' } } }],
      ...(after && { id: { gt: after } }),
    },
    include: {
      type: true,
      location: { select: { name: true } },
      asset: { select: { number: true, name: true } },
      certificates: { orderBy: [{ issuedOn: 'desc' }, { createdAt: 'desc' }], take: 1 },
      remedials: { select: { status: true } },
    },
    orderBy: { id: 'asc' },
    take: BATCH,
  });
  const due = rows.flatMap((row) => {
    const latest = row.certificates[0];
    const state = complianceStatus(
      {
        notApplicable: false,
        firstDueOn: row.firstDueOn ? dayOf(row.firstDueOn) : null,
        frequencyMonths: row.type.frequencyMonths,
        warnDays: row.type.warnDays,
        latest: latest
          ? {
              issuedOn: dayOf(latest.issuedOn),
              expiresOn: latest.expiresOn ? dayOf(latest.expiresOn) : null,
              result: latest.result as ComplianceResult,
            }
          : null,
        openRemedials: row.remedials.filter((r) => REMEDIAL_OPEN.includes(r.status as RemedialStatus)).length,
      },
      today,
    );
    return complianceNeedsAction(state, row.type.warnDays, today) ? [{ row, state }] : [];
  });
  if (!due.length) return rows;

  const roles = await tx.role.findMany({
    where: { tenantId, permissions: { has: 'compliance.read' } },
    select: { key: true, scope: true, permissions: true },
  });
  const scopes = new Map(roles.map(({ key, scope }) => [key, scope]));
  const managers = new Set(
    roles.filter(({ permissions }) => permissions.includes('compliance.manage')).map(({ key }) => key),
  );
  const members = await tx.membership.findMany({
    where: { tenantId, status: 'active' },
    select: {
      id: true,
      tenantId: true,
      role: true,
      locationScoped: true,
      account: { select: { email: true } },
      sites: { select: { locationId: true } },
    },
  });
  const ancestors = await tx.locationPath.findMany({
    where: { tenantId, descendantId: { in: [...new Set(due.map(({ row }) => row.locationId))] } },
    select: { ancestorId: true, descendantId: true },
  });
  const ancestry = new Map<string, Set<string>>();
  for (const { descendantId, ancestorId } of ancestors) {
    if (!ancestry.has(descendantId)) ancestry.set(descendantId, new Set());
    ancestry.get(descendantId)!.add(ancestorId);
  }
  for (const { row, state } of due) {
    const overdue = state.status === 'overdue';
    const subject = row.asset ? `${row.asset.number} ${row.asset.name}` : row.location.name;
    const title = overdue ? 'Compliance check overdue' : 'Compliance check due soon';
    const body = `${row.type.name} for ${subject} is ${overdue ? 'overdue' : 'due'}${state.dueOn ? ` (${overdue ? 'was due' : 'due'} ${state.dueOn})` : ''}.`;
    const grants = ancestry.get(row.locationId);
    // The person responsible, or with nobody named the people who manage compliance, in both cases only those whose
    // role can read compliance and who can see the place now (an assignment can outlive a change of site access).
    const recipients = members.filter(
      (m) =>
        (row.responsibleId ? m.id === row.responsibleId : managers.has(m.role)) &&
        scopes.has(m.role) &&
        (hasAllLocationAccess(m, scopes.get(m.role)) || m.sites.some(({ locationId }) => grants?.has(locationId))),
    );
    const rowsToAdd = recipients.map((m) => ({
      tenantId,
      recipientId: m.id,
      recipientEmail: m.account.email,
      eventKey: `compliance.${state.status}:${row.id}:${state.dueOn ?? 'none'}:${m.id}`,
      title,
      body,
    }));
    if (!rowsToAdd.length) continue;
    const created = await tx.notification.createManyAndReturn({
      data: rowsToAdd,
      skipDuplicates: true,
      select: { id: true },
    });
    if (created.length)
      await tx.outboxMessage.createMany({
        data: created.map(({ id }) => ({ tenantId, topic: 'notification.deliver', payload: { notificationId: id } })),
      });
  }
  return rows;
}

/** Sends the compliance alerts and books the jobs for one organisation, each only if its plan includes it. */
export async function scanCompliance(db: PrismaClient, tenantId: string, now = new Date()) {
  const today = localDate(now, PPM_TIME_ZONE);
  const features = await withTenant(db, tenantId, async (tx) => {
    const tenant = await tx.tenant.findFirst({
      where: { id: tenantId, status: 'active' },
      include: { entitlements: true },
    });
    return tenant ? resolveEntitlements(tenant.plan, tenant.entitlements).features : [];
  });
  if (!features.includes('compliance_basic')) return { alerted: false, created: 0 };
  let after: string | undefined;
  do {
    const rows = await withTenant(db, tenantId, (tx) => alertBatch(tx, tenantId, today, after));
    after = rows.length === BATCH ? rows.at(-1)?.id : undefined;
  } while (after);
  let created = 0;
  if (features.includes('work_orders'))
    created = (await withTenant(db, tenantId, (tx) => generateComplianceJobs(tx, { tenantId, today }))).created;
  return { alerted: true, created };
}

register('compliance.scan', async (_payload, ctx) => {
  const now = new Date();
  let after: string | undefined;
  let failed = 0;
  do {
    const tenants = await ctx.db.tenant.findMany({
      where: { status: 'active', ...(after && { id: { gt: after } }) },
      orderBy: { id: 'asc' },
      take: BATCH,
      select: { id: true },
    });
    for (const { id } of tenants) {
      try {
        const result = await scanCompliance(ctx.db, id, now);
        if (result.created) ctx.log(`Compliance: ${result.created} job(s) raised for tenant ${id}`);
      } catch (error) {
        failed++;
        ctx.log(`compliance scan failed for tenant ${id}: ${error instanceof Error ? error.name : 'unknown error'}`);
      }
    }
    after = tenants.length === BATCH ? tenants.at(-1)?.id : undefined;
  } while (after);
  if (failed) throw new Error(`Could not finish compliance alerts for ${failed} organisation(s).`);
});

export async function scheduleComplianceScan(queue: Queue<JobData>) {
  await queue.upsertJobScheduler('compliance-scan', COMPLIANCE_SCAN_SCHEDULE, {
    name: 'compliance.scan',
    data: { messageId: 'compliance-scan', tenantId: null, payload: {} },
    opts: { attempts: 5, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 30, removeOnFail: 90 },
  });
}
