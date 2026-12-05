import type { PrismaClient } from '@prisma/client';
import { seedId } from './ids';

/**
 * Cardiff HQ checks contractors in: a 250 metre fence round its coordinates and an induction that lasts a year.
 * Cara Lloyd of Sparks Electrical has done it, and has one finished visit, so the portal has something to show.
 */
export async function seedSiteVisits(db: PrismaClient): Promise<void> {
  const slug = 'demo-estates';
  const tenantId = seedId('tenant:' + slug);
  const locationId = seedId(`location:${slug}:CDF`);
  const membershipId = seedId(`membership:${slug}:contractor`);
  const contractorId = seedId(`contractor:${slug}:sparks`);
  const manager = seedId(`membership:${slug}:manager`);
  const now = new Date();
  const daysAgo = (days: number, hour = 0) => new Date(now.getTime() - days * 86_400_000 - hour * 3_600_000);

  const ruleId = seedId(`site-access-rule:${slug}:CDF`);
  const rule = {
    latitude: 51.4748,
    longitude: -3.1763,
    radiusMetres: 250,
    inductionRequired: true,
    inductionValidDays: 365,
  };
  await db.siteAccessRule.upsert({
    where: { id: ruleId },
    update: rule,
    create: { id: ruleId, tenantId, locationId, ...rule },
  });

  const inductionId = seedId(`site-induction:${slug}:CDF:sparks`);
  const induction = {
    contractorId,
    membershipId,
    completedAt: daysAgo(60),
    expiresAt: new Date(daysAgo(60).getTime() + 365 * 86_400_000),
    recordedById: manager,
    note: 'Site induction with the facilities team.',
  };
  await db.siteInduction.upsert({
    where: { id: inductionId },
    update: induction,
    create: { id: inductionId, tenantId, locationId, ...induction },
  });

  const visitId = seedId(`site-visit:${slug}:CDF:sparks:1`);
  const visit = {
    contractorId,
    membershipId,
    signedInAt: daysAgo(3, 6),
    signedOutAt: daysAgo(3, 1),
    inDistanceM: 85,
    inChecked: true,
    outDistanceM: 60,
    outChecked: true,
  };
  await db.siteVisit.upsert({
    where: { id: visitId },
    update: visit,
    create: { id: visitId, tenantId, locationId, ...visit },
  });
}
