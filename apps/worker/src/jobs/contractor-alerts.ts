import type { Queue } from 'bullmq';
import { evaluateContractors, withTenant, type PrismaClient, type Tx } from '@fmstead/db';
import {
  documentStatus,
  localDate,
  resolveEntitlements,
  UK_TIME_ZONE,
  daysBetween,
  type ContractorDocumentType,
  CONTRACTOR_DOCUMENT_TYPES,
} from '@fmstead/shared';
import { register } from '../handlers';
import type { JobData } from '../index';

const BATCH = 100;
const dayOf = (value: Date) => value.toISOString().slice(0, 10);
/** Days before a document runs out that the managers are told, then once it has. */
const STAGES = [30, 14, 7] as const;

/** Early each morning UK time, after the contract scan. Safe to repeat. */
export const CONTRACTOR_SCAN_SCHEDULE = { pattern: '50 6 * * *', tz: 'Europe/London' };

const stageOf = (daysLeft: number): string | null => {
  if (daysLeft < 0) return 'past';
  const stage = [...STAGES].reverse().find((limit) => daysLeft <= limit);
  return stage === undefined ? null : String(stage);
};

/**
 * Suspends approved contractors whose required insurance or accreditation has run out, brings back the ones whose
 * documents are current again, and tells the people who manage contractors about each, and about documents that are
 * about to run out (30, 14 and 7 days before, then once they have). One notice per person, document and stage.
 */
async function scanOne(tx: Tx, tenantId: string, today: string) {
  // The same lock the API takes for contractor changes, so a manager's change and this check never cross.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'contractors:' + tenantId}))`;
  const changes = await evaluateContractors(tx, tenantId, today);

  const roles = await tx.role.findMany({
    where: { tenantId, permissions: { has: 'contractors.manage' } },
    select: { key: true },
  });
  const managers = await tx.membership.findMany({
    where: { tenantId, status: 'active', role: { in: roles.map(({ key }) => key) } },
    select: { id: true, account: { select: { email: true } } },
  });
  if (!managers.length) return;

  const notices: { eventKey: string; title: string; body: string }[] = [];
  for (const change of changes) {
    notices.push({
      eventKey: `contractor.status:${change.contractorId}:${change.to}:${today}`,
      title: change.to === 'suspended' ? 'Contractor suspended' : 'Contractor reinstated',
      body:
        change.to === 'suspended'
          ? `${change.name} was suspended and can’t be given new jobs: ${change.problems.join(', ')}.`
          : `${change.name} has its documents in date again and can be given jobs.`,
    });
  }

  // Documents about to run out, among those each approved contractor must hold. The latest of each kind counts.
  const contractors = await tx.contractor.findMany({
    where: { tenantId, status: 'approved' },
    select: { id: true, name: true, requiredDocuments: true, documents: true },
  });
  for (const contractor of contractors) {
    for (const typeKey of contractor.requiredDocuments) {
      const mine = contractor.documents.filter((document) => document.typeKey === typeKey);
      const latest = mine.sort(
        (a, b) => (b.expiresOn?.getTime() ?? Infinity) - (a.expiresOn?.getTime() ?? Infinity),
      )[0];
      if (!latest?.expiresOn) continue;
      const on = dayOf(latest.expiresOn);
      if (documentStatus(on, today) === 'current') continue;
      const left = daysBetween(today, on);
      const stage = stageOf(left);
      if (!stage) continue;
      const label = CONTRACTOR_DOCUMENT_TYPES[typeKey as ContractorDocumentType]?.label ?? typeKey;
      notices.push({
        eventKey: `contractor.document:${latest.id}:${stage}`,
        title: left < 0 ? 'Contractor document has run out' : 'Contractor document running out',
        body:
          left < 0
            ? `${contractor.name}: ${label} ran out on ${on}.`
            : `${contractor.name}: ${label} runs out in ${left} ${left === 1 ? 'day' : 'days'} (${on}).`,
      });
    }
  }

  for (const notice of notices) {
    const created = await tx.notification.createManyAndReturn({
      data: managers.map((member) => ({
        tenantId,
        recipientId: member.id,
        recipientEmail: member.account.email,
        eventKey: `${notice.eventKey}:${member.id}`,
        title: notice.title,
        body: notice.body,
      })),
      skipDuplicates: true,
      select: { id: true },
    });
    if (created.length) {
      await tx.outboxMessage.createMany({
        data: created.map(({ id }) => ({ tenantId, topic: 'notification.deliver', payload: { notificationId: id } })),
      });
    }
  }
}

/** Runs the contractor checks for one organisation, if its plan includes contractors. Safe to repeat. */
export async function scanContractors(db: PrismaClient, tenantId: string, now = new Date()) {
  const today = localDate(now, UK_TIME_ZONE);
  const features = await withTenant(db, tenantId, async (tx) => {
    const tenant = await tx.tenant.findFirst({
      where: { id: tenantId, status: 'active' },
      include: { entitlements: true },
    });
    return tenant ? resolveEntitlements(tenant.plan, tenant.entitlements).features : [];
  });
  if (!features.includes('contractors')) return { scanned: false };
  await withTenant(db, tenantId, (tx) => scanOne(tx, tenantId, today));
  return { scanned: true };
}

register('contractors.scan', async (_payload, ctx) => {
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
        await scanContractors(ctx.db, id, now);
      } catch (error) {
        failed++;
        ctx.log(`contractor scan failed for tenant ${id}: ${error instanceof Error ? error.name : 'unknown error'}`);
      }
    }
    after = tenants.length === BATCH ? tenants.at(-1)?.id : undefined;
  } while (after);
  if (failed) throw new Error(`Could not finish contractor checks for ${failed} organisation(s).`);
});

export async function scheduleContractorScan(queue: Queue<JobData>) {
  await queue.upsertJobScheduler('contractors-scan', CONTRACTOR_SCAN_SCHEDULE, {
    name: 'contractors.scan',
    data: { messageId: 'contractors-scan', tenantId: null, payload: {} },
    opts: { attempts: 5, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 30, removeOnFail: 90 },
  });
}
