import type { Queue } from 'bullmq';
import { hasAllLocationAccess, withTenant, type PrismaClient, type Tx } from '@fmstead/db';
import {
  contractAlertStage,
  contractState,
  criticalDates,
  localDate,
  resolveEntitlements,
  UK_TIME_ZONE,
  type ContractStatus,
} from '@fmstead/shared';
import { register } from '../handlers';
import type { JobData } from '../index';

const BATCH = 100;
const dayOf = (value: Date) => value.toISOString().slice(0, 10);

/** Early each morning UK time, after the compliance scan. Safe to repeat. */
export const CONTRACT_SCAN_SCHEDULE = { pattern: '45 6 * * *', tz: 'Europe/London' };

/**
 * Tells the person who looks after each running contract that a date is coming up: the last day to give notice, a
 * break or the end of the term, or a date they added. A contract with nobody named goes to the people who manage
 * contracts. One notice per person, date and stage (90, 60, 30, 14 and 7 days before, then once it has passed), so a
 * missed day is caught up and nothing is repeated each day.
 */
async function alertBatch(tx: Tx, tenantId: string, today: string, after?: string) {
  const rows = await tx.contract.findMany({
    where: { tenantId, status: 'active', ...(after && { id: { gt: after } }) },
    include: { dates: true },
    orderBy: { id: 'asc' },
    take: BATCH,
  });
  const due = rows.flatMap((row) => {
    const term = {
      status: row.status as ContractStatus,
      startsOn: dayOf(row.startsOn),
      endsOn: row.endsOn ? dayOf(row.endsOn) : null,
      noticeDays: row.noticeDays,
      breakOn: row.breakOn ? dayOf(row.breakOn) : null,
      autoRenews: row.autoRenews,
    };
    const state = contractState(term, today);
    // A contract whose term has just run out is still announced, once, so the end of the term is never a silent one.
    // Dates that went by more than a week ago are dropped below.
    if (state !== 'active' && state !== 'ending' && state !== 'expired') return [];
    return criticalDates(
      term,
      row.dates.map((d) => ({ id: d.id, label: d.label, on: dayOf(d.on), done: d.done })),
      today,
      7,
    ).flatMap((date) => {
      const stage = contractAlertStage(date.daysLeft);
      return stage ? [{ row, date, stage }] : [];
    });
  });
  if (!due.length) return rows;

  const roles = await tx.role.findMany({
    where: { tenantId, permissions: { has: 'contracts.read' } },
    select: { key: true, scope: true, permissions: true },
  });
  const scopes = new Map(roles.map(({ key, scope }) => [key, scope]));
  const managers = new Set(
    roles.filter(({ permissions }) => permissions.includes('contracts.manage')).map(({ key }) => key),
  );
  const members = await tx.membership.findMany({
    where: { tenantId, status: 'active' },
    select: { id: true, tenantId: true, role: true, locationScoped: true, account: { select: { email: true } } },
  });
  // Contracts are for people who can see every site, so a notice goes only to them.
  const eligible = members.filter((m) => scopes.has(m.role) && hasAllLocationAccess(m, scopes.get(m.role)));
  for (const { row, date, stage } of due) {
    const past = date.daysLeft < 0;
    // The person who looks after it, or the people who manage contracts when nobody is named or that person can no
    // longer see contracts (left, changed role or limited to some sites), so a date is never announced to nobody.
    const owner = row.ownerId ? eligible.find((m) => m.id === row.ownerId) : undefined;
    const recipients = owner ? [owner] : eligible.filter((m) => managers.has(m.role));
    const days = Math.abs(date.daysLeft);
    const when = past
      ? `${days} ${days === 1 ? 'day' : 'days'} ago (${date.on})`
      : date.daysLeft === 0
        ? `today (${date.on})`
        : `in ${days} ${days === 1 ? 'day' : 'days'} (${date.on})`;
    const rowsToAdd = recipients.map((m) => ({
      tenantId,
      recipientId: m.id,
      recipientEmail: m.account.email,
      eventKey: `contract.date:${row.id}:${date.key}:${stage}:${m.id}`,
      title: past ? 'Contract date passed' : 'Contract date coming up',
      body: `${row.number} ${row.name}. ${date.label}: ${when}.`,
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

/** Sends the contract date alerts for one organisation, if its plan includes contracts. Safe to repeat. */
export async function scanContracts(db: PrismaClient, tenantId: string, now = new Date()) {
  const today = localDate(now, UK_TIME_ZONE);
  const features = await withTenant(db, tenantId, async (tx) => {
    const tenant = await tx.tenant.findFirst({
      where: { id: tenantId, status: 'active' },
      include: { entitlements: true },
    });
    return tenant ? resolveEntitlements(tenant.plan, tenant.entitlements).features : [];
  });
  if (!features.includes('contracts')) return { alerted: false };
  let after: string | undefined;
  do {
    const rows = await withTenant(db, tenantId, (tx) => alertBatch(tx, tenantId, today, after));
    after = rows.length === BATCH ? rows.at(-1)?.id : undefined;
  } while (after);
  return { alerted: true };
}

register('contracts.scan', async (_payload, ctx) => {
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
        await scanContracts(ctx.db, id, now);
      } catch (error) {
        failed++;
        ctx.log(`contract scan failed for tenant ${id}: ${error instanceof Error ? error.name : 'unknown error'}`);
      }
    }
    after = tenants.length === BATCH ? tenants.at(-1)?.id : undefined;
  } while (after);
  if (failed) throw new Error(`Could not finish contract alerts for ${failed} organisation(s).`);
});

export async function scheduleContractScan(queue: Queue<JobData>) {
  await queue.upsertJobScheduler('contracts-scan', CONTRACT_SCAN_SCHEDULE, {
    name: 'contracts.scan',
    data: { messageId: 'contracts-scan', tenantId: null, payload: {} },
    opts: { attempts: 5, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 30, removeOnFail: 90 },
  });
}
