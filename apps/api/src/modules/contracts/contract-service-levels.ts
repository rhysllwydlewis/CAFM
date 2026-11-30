import type { Tx } from '@fmstead/db';
import { localDate, resolveEntitlements, UK_TIME_ZONE } from '@fmstead/shared';

/** What a contract promises for one priority, in place of the organisation's own matrix. */
export interface ContractLevel {
  respondMinutes: number;
  attendMinutes: number;
  fixMinutes: number;
  businessHours: boolean;
}

/**
 * The contract whose service levels apply to work at a place: the client contract that is active on the day and
 * covers the place, or somewhere above it, and has service levels set. When several do, the one covering the nearest
 * place wins (a contract for one building beats a contract for the whole estate), then the one that started last.
 * Supplier contracts are measured against the jobs people link to them. They never change a job's targets.
 */
export async function contractForLocation(
  tx: Tx,
  tenantId: string,
  locationId: string,
  at: Date,
): Promise<string | null> {
  const today = new Date(`${localDate(at, UK_TIME_ZONE)}T00:00:00Z`);
  const candidates = await tx.contract.findMany({
    where: {
      tenantId,
      kind: 'client',
      status: 'active',
      startsOn: { lte: today },
      OR: [{ endsOn: null }, { endsOn: { gte: today } }],
      slas: { some: {} },
      locations: { some: { location: { descendants: { some: { descendantId: locationId } } } } },
    },
    select: { id: true, startsOn: true, number: true, locations: { select: { locationId: true } } },
  });
  if (candidates.length === 0) return null;
  // Contracts a plan no longer includes (after a downgrade) stay on the register but stop setting service levels.
  const tenant = await tx.tenant.findFirst({ where: { id: tenantId }, include: { entitlements: true } });
  if (!tenant || !resolveEntitlements(tenant.plan, tenant.entitlements).features.includes('contracts')) return null;
  if (candidates.length === 1) return candidates[0]!.id;

  // How deep each covered place sits: the number of places above it. Deeper is nearer to the job.
  const covered = candidates.flatMap(({ locations }) => locations.map(({ locationId: id }) => id));
  const above = await tx.locationPath.findMany({
    where: { tenantId, descendantId: { in: covered } },
    select: { descendantId: true, ancestorId: true },
  });
  const depth = new Map<string, number>();
  for (const { descendantId } of above) depth.set(descendantId, (depth.get(descendantId) ?? 0) + 1);
  const reaches = await tx.locationPath.findMany({
    where: { tenantId, descendantId: locationId, ancestorId: { in: covered } },
    select: { ancestorId: true },
  });
  const near = new Set(reaches.map(({ ancestorId }) => ancestorId));
  const nearest = (row: (typeof candidates)[number]) =>
    Math.max(
      ...row.locations.filter(({ locationId: id }) => near.has(id)).map(({ locationId: id }) => depth.get(id) ?? 0),
    );
  return [...candidates].sort(
    (a, b) =>
      nearest(b) - nearest(a) || b.startsOn.getTime() - a.startsOn.getTime() || a.number.localeCompare(b.number),
  )[0]!.id;
}

/** The contract's promise for a priority, or null when it has none for it (the organisation's matrix applies). */
export async function contractLevel(
  tx: Tx,
  tenantId: string,
  contractId: string | null | undefined,
  priority: number,
): Promise<ContractLevel | null> {
  if (!contractId) return null;
  const row = await tx.contractSla.findFirst({
    where: { tenantId, contractId, priority },
    select: { respondMinutes: true, attendMinutes: true, fixMinutes: true, businessHours: true },
  });
  return row ?? null;
}
