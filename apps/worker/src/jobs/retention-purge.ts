import type { Queue } from 'bullmq';
import { withTenant, type PrismaClient, type Tx } from '@fmstead/db';
import { RETENTION_DATA_TYPES, type RetentionDataTypeKey } from '@fmstead/shared';
import { register } from '../handlers';
import type { JobData } from '../index';

/** Most records one kind of data purges per organisation per run, so a first run on a big backlog stays gentle. */
const PURGE_LIMIT = 500;
/** Pages of candidates read per kind per run, so a large pile of held records can't keep one run busy for ever. */
const MAX_PAGES = 10;
const TENANT_BATCH = 100;
const DAY_MS = 86_400_000;

/** Nightly, after the demo reset and the other scans. Safe to repeat. */
export const RETENTION_PURGE_SCHEDULE = { pattern: '20 2 * * *', tz: 'Europe/London' };

/** Closed states of the built-in lifecycles. Records in a state an organisation's workflow adds are kept. */
const CLOSED_REQUEST_STATUSES = ['closed', 'rejected', 'merged'];
const CLOSED_WORK_ORDER_STATUSES = ['closed', 'cancelled'];

export interface PurgeResult {
  /** Records deleted, by kind of data. */
  purged: Partial<Record<RetentionDataTypeKey, number>>;
  /** Records past their period that were kept because of a legal hold or because something still links to them. */
  kept: number;
}

/** The days to keep each kind of data for one organisation: its own period, else the standard one (null keeps it). */
async function periods(tx: Tx, tenantId: string): Promise<Map<string, number | null>> {
  const saved = await tx.retentionPolicy.findMany({ where: { tenantId } });
  const byType = new Map(saved.map((row) => [row.dataType, row.retentionDays]));
  return new Map(
    RETENTION_DATA_TYPES.map((type) => {
      const days = byType.has(type.key) ? byType.get(type.key)! : type.defaultDays;
      // Never purge sooner than the minimum, whatever was saved.
      return [type.key, days === null ? null : Math.max(days, type.minDays)];
    }),
  );
}

async function heldIds(tx: Tx, tenantId: string, entityType: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const holds = await tx.legalHold.findMany({
    where: { tenantId, entityType, entityId: { in: ids }, releasedAt: null },
    select: { entityId: true },
  });
  return new Set(holds.map((hold) => hold.entityId));
}

async function auditPurge(tx: Tx, tenantId: string, entityType: string, entityId: string | null, changes: object) {
  await tx.auditEvent.create({
    data: { tenantId, action: 'retention.purged', entityType, entityId, changes: { ...changes, source: 'retention' } },
  });
}

/**
 * Deletes one record in its own transaction, rechecking for a hold inside it so a hold placed after the list was read
 * still wins. A record something else still links to (a job on a request, say) is kept, not forced.
 */
async function purgeRecord(
  db: PrismaClient,
  tenantId: string,
  entityType: 'request' | 'work_order',
  id: string,
  dataType: RetentionDataTypeKey,
  days: number,
  eligible: { updatedAt: { lt: Date }; status: { in: string[] } },
): Promise<boolean> {
  try {
    return await withTenant(db, tenantId, async (tx) => {
      // Shares a lock with legal hold placement (RetentionController), so a hold that commits first is seen below
      // and a hold placed after this transaction starts waits for the delete, then finds the record gone.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`legal-hold:${tenantId}:${entityType}:${id}`}))`;
      if ((await heldIds(tx, tenantId, entityType, [id])).has(id)) return false;
      // The age and status are checked again in the delete itself, so a record edited since the list was read stays.
      const removed =
        entityType === 'request'
          ? await tx.serviceRequest.deleteMany({ where: { id, tenantId, ...eligible } })
          : await tx.workOrder.deleteMany({ where: { id, tenantId, ...eligible } });
      if (removed.count === 0) return false;
      await auditPurge(tx, tenantId, entityType, id, { dataType, retentionDays: days });
      return true;
    });
  } catch (error) {
    // A foreign key still points at it. Anything else is a real failure.
    if ((error as { code?: string }).code === 'P2003' || (error as { code?: string }).code === 'P2014') return false;
    throw error;
  }
}

async function purgeClosedRecords(
  db: PrismaClient,
  tenantId: string,
  entityType: 'request' | 'work_order',
  dataType: RetentionDataTypeKey,
  days: number,
  cutoff: Date,
  result: PurgeResult,
  limit: number,
) {
  const where = {
    tenantId,
    updatedAt: { lt: cutoff },
    status: { in: entityType === 'request' ? CLOSED_REQUEST_STATUSES : CLOSED_WORK_ORDER_STATUSES },
  };
  // Records that are kept (held or linked) stay in the list, so page past them rather than re-reading the same ones.
  let cursor: string | undefined;
  let purged = 0;
  for (let page = 0; page < MAX_PAGES && purged < limit; page++) {
    const candidates = await withTenant(db, tenantId, (tx) => {
      const query = {
        where,
        select: { id: true },
        orderBy: [{ updatedAt: 'asc' as const }, { id: 'asc' as const }],
        take: limit,
        ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      };
      return entityType === 'request' ? tx.serviceRequest.findMany(query) : tx.workOrder.findMany(query);
    });
    if (!candidates.length) break;
    for (const { id } of candidates) {
      if (purged >= limit) break;
      if (
        await purgeRecord(db, tenantId, entityType, id, dataType, days, {
          updatedAt: where.updatedAt,
          status: where.status,
        })
      ) {
        result.purged[dataType] = (result.purged[dataType] ?? 0) + 1;
        purged++;
      } else {
        result.kept++;
      }
    }
    if (candidates.length < limit) break;
    cursor = candidates.at(-1)!.id;
  }
}

/**
 * Deletes data past its retention period for one organisation (doc 09): closed jobs and requests, notifications and
 * contractor site visits. Records on legal hold are skipped, every purge is audited, and a period of "keep" purges
 * nothing. The audit log is append-only for the app role, so it is never purged here. Safe to repeat.
 */
export async function purgeRetention(
  db: PrismaClient,
  tenantId: string,
  now = new Date(),
  limit = PURGE_LIMIT,
): Promise<PurgeResult> {
  const result: PurgeResult = { purged: {}, kept: 0 };
  const days = await withTenant(db, tenantId, (tx) => periods(tx, tenantId));
  const cutoffFor = (key: RetentionDataTypeKey) => {
    const period = days.get(key);
    return period == null ? null : new Date(now.getTime() - period * DAY_MS);
  };

  // Jobs first, because a request with a job still linked to it is kept.
  const jobCutoff = cutoffFor('closed_work_orders');
  if (jobCutoff) {
    await purgeClosedRecords(
      db,
      tenantId,
      'work_order',
      'closed_work_orders',
      days.get('closed_work_orders')!,
      jobCutoff,
      result,
      limit,
    );
  }
  const requestCutoff = cutoffFor('closed_requests');
  if (requestCutoff) {
    await purgeClosedRecords(
      db,
      tenantId,
      'request',
      'closed_requests',
      days.get('closed_requests')!,
      requestCutoff,
      result,
      limit,
    );
  }

  const noticeCutoff = cutoffFor('notifications');
  if (noticeCutoff) {
    const count = await withTenant(db, tenantId, async (tx) => {
      const old = await tx.notification.findMany({
        where: { tenantId, createdAt: { lt: noticeCutoff } },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
        take: PURGE_LIMIT,
      });
      if (!old.length) return 0;
      const removed = await tx.notification.deleteMany({ where: { tenantId, id: { in: old.map((n) => n.id) } } });
      await auditPurge(tx, tenantId, 'notification', null, {
        dataType: 'notifications',
        retentionDays: days.get('notifications'),
        count: removed.count,
      });
      return removed.count;
    });
    if (count) result.purged.notifications = count;
  }

  const visitCutoff = cutoffFor('site_visits');
  if (visitCutoff) {
    const count = await withTenant(db, tenantId, async (tx) => {
      // A visit still signed in is never purged, however old.
      const old = await tx.siteVisit.findMany({
        where: { tenantId, signedOutAt: { not: null, lt: visitCutoff } },
        select: { id: true },
        orderBy: { signedInAt: 'asc' },
        take: PURGE_LIMIT,
      });
      if (!old.length) return 0;
      const removed = await tx.siteVisit.deleteMany({ where: { tenantId, id: { in: old.map((v) => v.id) } } });
      await auditPurge(tx, tenantId, 'site_visit', null, {
        dataType: 'site_visits',
        retentionDays: days.get('site_visits'),
        count: removed.count,
      });
      return removed.count;
    });
    if (count) result.purged.site_visits = count;
  }
  return result;
}

register('retention.purge', async (_payload, ctx) => {
  const now = new Date();
  let after: string | undefined;
  let failed = 0;
  do {
    const tenants = await ctx.db.tenant.findMany({
      where: { status: 'active', ...(after && { id: { gt: after } }) },
      orderBy: { id: 'asc' },
      take: TENANT_BATCH,
      select: { id: true },
    });
    for (const { id } of tenants) {
      try {
        const result = await purgeRetention(ctx.db, id, now);
        const total = Object.values(result.purged).reduce((sum, n) => sum + n, 0);
        if (total || result.kept) ctx.log(`retention purge for tenant ${id}: ${total} removed, ${result.kept} kept`);
      } catch (error) {
        failed++;
        ctx.log(`retention purge failed for tenant ${id}: ${error instanceof Error ? error.name : 'unknown error'}`);
      }
    }
    after = tenants.length === TENANT_BATCH ? tenants.at(-1)?.id : undefined;
  } while (after);
  if (failed) throw new Error(`Could not finish the retention purge for ${failed} organisation(s).`);
});

export async function scheduleRetentionPurge(queue: Queue<JobData>) {
  await queue.upsertJobScheduler('retention-purge', RETENTION_PURGE_SCHEDULE, {
    name: 'retention.purge',
    data: { messageId: 'retention-purge', tenantId: null, payload: {} },
    opts: { attempts: 5, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 30, removeOnFail: 90 },
  });
}
