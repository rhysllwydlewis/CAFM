import type { Queue } from 'bullmq';
import { hasAllLocationAccess, withTenant, type PrismaClient, type Tx } from '@fmstead/db';
import { daysBetween, localDate, resolveEntitlements, UK_TIME_ZONE } from '@fmstead/shared';
import { register } from '../handlers';
import type { JobData } from '../index';

const BATCH = 100;
const dayOf = (value: Date) => value.toISOString().slice(0, 10);
/** Days before a date that the managers are told, then once it has passed. */
const STAGES = [30, 14, 7] as const;

/** Early each morning UK time, after the contractor checks. Safe to repeat. */
export const DOCUMENT_SCAN_SCHEDULE = { pattern: '55 6 * * *', tz: 'Europe/London' };

const stageOf = (daysLeft: number): string | null => {
  if (daysLeft < 0) return 'past';
  const stage = [...STAGES].reverse().find((limit) => daysLeft <= limit);
  return stage === undefined ? null : String(stage);
};

/**
 * Tells the people who manage documents when an active document is about to expire or fall due for review (30, 14 and
 * 7 days before, then once it has). Only the latest date counts: change the date and the reminders start again. One
 * notice per person, document, date and stage.
 */
async function scanOne(tx: Tx, tenantId: string, today: string) {
  const roles = await tx.role.findMany({
    where: { tenantId, permissions: { has: 'documents.manage' } },
    select: { key: true, scope: true },
  });
  const scopes = new Map(roles.map(({ key, scope }) => [key, scope]));
  const candidates = await tx.membership.findMany({
    where: { tenantId, status: 'active', role: { in: [...scopes.keys()] } },
    select: { id: true, tenantId: true, role: true, locationScoped: true, account: { select: { email: true } } },
  });
  // The library is for people who can see every site (the API refuses everyone else), so only they are told.
  const managers = candidates.filter((member) => hasAllLocationAccess(member, scopes.get(member.role)));
  if (!managers.length) return;

  const horizon = new Date(`${today}T00:00:00Z`);
  horizon.setUTCDate(horizon.getUTCDate() + STAGES[0]);
  const documents = await tx.document.findMany({
    where: {
      tenantId,
      status: 'active',
      OR: [{ expiresOn: { lte: horizon } }, { reviewOn: { lte: horizon } }],
    },
    select: { id: true, title: true, expiresOn: true, reviewOn: true },
  });

  const notices: { eventKey: string; title: string; body: string }[] = [];
  for (const document of documents) {
    for (const [kind, value] of [
      ['expiry', document.expiresOn],
      ['review', document.reviewOn],
    ] as const) {
      if (!value) continue;
      const on = dayOf(value);
      const left = daysBetween(today, on);
      const stage = stageOf(left);
      if (!stage) continue;
      const expiry = kind === 'expiry';
      const when =
        left < 0
          ? `${expiry ? 'ran out' : 'was due for review'} on ${on}`
          : `${expiry ? 'runs out' : 'is due for review'} in ${left} ${left === 1 ? 'day' : 'days'} (${on})`;
      notices.push({
        eventKey: `document.${kind}:${document.id}:${on}:${stage}`,
        title: expiry
          ? left < 0
            ? 'Document has run out'
            : 'Document running out'
          : left < 0
            ? 'Document review overdue'
            : 'Document review due soon',
        body: `${document.title} ${when}.`,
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

/** Runs the document reminders for one organisation, if its plan includes documents. Safe to repeat. */
export async function scanDocuments(db: PrismaClient, tenantId: string, now = new Date()) {
  const today = localDate(now, UK_TIME_ZONE);
  const features = await withTenant(db, tenantId, async (tx) => {
    const tenant = await tx.tenant.findFirst({
      where: { id: tenantId, status: 'active' },
      include: { entitlements: true },
    });
    return tenant ? resolveEntitlements(tenant.plan, tenant.entitlements).features : [];
  });
  if (!features.includes('documents')) return { scanned: false };
  await withTenant(db, tenantId, (tx) => scanOne(tx, tenantId, today));
  return { scanned: true };
}

register('documents.scan', async (_payload, ctx) => {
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
        await scanDocuments(ctx.db, id, now);
      } catch (error) {
        failed++;
        ctx.log(`document scan failed for tenant ${id}: ${error instanceof Error ? error.name : 'unknown error'}`);
      }
    }
    after = tenants.length === BATCH ? tenants.at(-1)?.id : undefined;
  } while (after);
  if (failed) throw new Error(`Could not finish document reminders for ${failed} organisation(s).`);
});

export async function scheduleDocumentScan(queue: Queue<JobData>) {
  await queue.upsertJobScheduler('documents-scan', DOCUMENT_SCAN_SCHEDULE, {
    name: 'documents.scan',
    data: { messageId: 'documents-scan', tenantId: null, payload: {} },
    opts: { attempts: 5, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 30, removeOnFail: 90 },
  });
}
