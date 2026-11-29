import type { Queue } from 'bullmq';
import { generateInspections, INSPECTION_TIME_ZONE, withTenant, type PrismaClient } from '@fmstead/db';
import { localDate, resolveEntitlements } from '@fmstead/shared';
import { register } from '../handlers';
import type { JobData } from '../index';

const BATCH = 100;
/** Hourly: a new schedule is picked up within the hour. Safe to repeat. */
export const INSPECTION_GENERATE_SCHEDULE = { every: 60 * 60_000 };

/** Raises the inspections that are due for one organisation, if it has the compliance module. */
export async function generateInspectionsForTenant(db: PrismaClient, tenantId: string, now = new Date()) {
  return withTenant(db, tenantId, async (tx) => {
    const tenant = await tx.tenant.findFirst({
      where: { id: tenantId, status: 'active' },
      include: { entitlements: true },
    });
    if (!tenant || !resolveEntitlements(tenant.plan, tenant.entitlements).features.includes('compliance')) return null;
    return generateInspections(tx, { tenantId, today: localDate(now, INSPECTION_TIME_ZONE) });
  });
}

register('inspections.generate-scan', async (_payload, ctx) => {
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
        const result = await generateInspectionsForTenant(ctx.db, id, now);
        if (result?.created) ctx.log(`Inspections: ${result.created} raised for tenant ${id}`);
      } catch (error) {
        failed++;
        ctx.log(
          `Inspection generation failed for tenant ${id}: ${error instanceof Error ? error.name : 'unknown error'}`,
        );
      }
    }
    after = tenants.length === BATCH ? tenants.at(-1)?.id : undefined;
  } while (after);
  if (failed) throw new Error(`Could not finish inspection generation for ${failed} organisation(s).`);
});

export async function scheduleInspectionGeneration(queue: Queue<JobData>) {
  await queue.upsertJobScheduler('inspections-generate', INSPECTION_GENERATE_SCHEDULE, {
    name: 'inspections.generate-scan',
    data: { messageId: 'inspections-generate', tenantId: null, payload: {} },
    opts: { attempts: 3, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 30, removeOnFail: 90 },
  });
}
