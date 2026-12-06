import type { PrismaClient } from '@prisma/client';
import { seed, seedRoles } from './seed';

export interface DemoResetResult {
  tenants: number;
  removedAccounts: number;
}

/**
 * The nightly demo reset (doc 06 § Demo operations): removes everything
 * visitors added to demo tenants and puts the seed back. Runs as the owner
 * role, from the worker, only when DEMO_MODE=true.
 *
 * `reseed: false` skips re-running the seed, for tests that reset a
 * throwaway demo tenant without touching the shared demo personas.
 */
export async function resetDemo(
  db: PrismaClient,
  opts: { tenantIds?: string[]; reseed?: boolean } = {},
): Promise<DemoResetResult> {
  const tenants = await db.tenant.findMany({
    where: { demo: true, ...(opts.tenantIds ? { id: { in: opts.tenantIds } } : {}) },
    select: { id: true },
  });
  const tenantIds = tenants.map((t) => t.id);
  if (!tenantIds.length) return { tenants: 0, removedAccounts: 0 };
  const where = { tenantId: { in: tenantIds } };

  // People who joined demo tenants (not the personas), and any account left with no organisation.
  const visitorMemberships = await db.membership.findMany({
    where: { ...where, account: { isDemo: false } },
    select: { id: true, accountId: true },
  });
  const visitorAccounts = [...new Set(visitorMemberships.map((m) => m.accountId))];

  await db.$transaction([
    db.session.deleteMany({ where }),
    db.invite.deleteMany({ where }),
    db.auditEvent.deleteMany({ where }),
    db.outboxMessage.deleteMany({ where }),
    db.capturedEmail.deleteMany({ where }),
    db.notification.deleteMany({ where }),
    db.legalHold.deleteMany({ where }),
    db.retentionPolicy.deleteMany({ where }),
    db.pushSubscription.deleteMany({ where }),
    db.notificationTemplate.deleteMany({ where }),
    db.labourRate.deleteMany({ where }),
    // Requests for quotes first: they point at work orders and contractors. Their invitations and quotes cascade.
    db.rfq.deleteMany({ where }),
    db.workOrder.deleteMany({ where }),
    db.checklistTemplate.deleteMany({ where }),
    db.savedView.deleteMany({ where }),
    db.roundScan.deleteMany({ where }),
    db.inspectionRoundRun.deleteMany({ where }),
    db.roundCheckpoint.deleteMany({ where }),
    db.inspectionRound.deleteMany({ where }),
    db.inspection.deleteMany({ where }),
    db.inspectionSchedule.deleteMany({ where }),
    db.inspectionTemplate.deleteMany({ where }),
    db.ppmSchedule.deleteMany({ where }),
    db.ppmTaskTemplate.deleteMany({ where }),
    db.serviceRequest.deleteMany({ where }),
    db.contract.deleteMany({ where }),
    // The library: documents take their versions, links and files with them. Folders point at their parents, so the
    // parent links go first.
    db.document.deleteMany({ where }),
    db.documentFolder.updateMany({ where, data: { parentId: null } }),
    db.documentFolder.deleteMany({ where }),
    db.documentType.deleteMany({ where }),
    db.sorLibrary.deleteMany({ where }),
    db.rams.deleteMany({ where }),
    db.contractor.deleteMany({ where }),
    db.requestMailbox.deleteMany({ where }),
    db.requestPriority.deleteMany({ where }),
    db.requestType.deleteMany({ where }),
    db.complianceRemedial.deleteMany({ where }),
    db.complianceCertificate.deleteMany({ where }),
    db.complianceRequirement.deleteMany({ where }),
    db.complianceType.deleteMany({ where }),
    db.asset.deleteMany({ where }),
    db.assetClass.deleteMany({ where }),
    db.automationRule.deleteMany({ where }),
    db.approvalDelegation.deleteMany({ where }),
    db.approvalRequest.deleteMany({ where }),
    db.approvalFlow.deleteMany({ where }),
    db.team.deleteMany({ where }),
    db.moduleSetting.deleteMany({ where }),
    db.termOverride.deleteMany({ where }),
    db.location.deleteMany({ where }),
    db.membership.deleteMany({ where: { id: { in: visitorMemberships.map((m) => m.id) } } }),
    db.role.deleteMany({ where: { ...where, builtin: false } }),
    db.configVersion.deleteMany({ where }),
    db.fieldDefinition.deleteMany({ where }),
    db.numberSequence.deleteMany({ where }),
    // The demo personas save no display choices now (visitors would hand them on to each other), so this only clears
    // any left from before that. Only demo accounts in these tenants: a real person's choices are theirs to keep.
    db.account.updateMany({
      where: { isDemo: true, memberships: { some: where } },
      data: { preferences: {} },
    }),
  ]);
  const orphans = await db.account.findMany({
    where: { id: { in: visitorAccounts }, memberships: { none: {} } },
    select: { id: true },
  });
  await db.account.deleteMany({ where: { id: { in: orphans.map((a) => a.id) } } });

  for (const id of tenantIds) await seedRoles(db, id, true);
  if (opts.reseed !== false) await seed(db);
  return { tenants: tenantIds.length, removedAccounts: orphans.length };
}
