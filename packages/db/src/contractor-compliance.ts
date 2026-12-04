import { CONTRACTOR_DOCUMENT_TYPES, documentProblems, type ContractorDocumentType } from '@fmstead/shared';
import type { Tx } from './index';

export interface ContractorStatusChange {
  contractorId: string;
  name: string;
  to: 'suspended' | 'approved';
  /** Why it was suspended: insurance or accreditation. Null when it was reinstated. */
  reason: 'insurance' | 'accreditation' | null;
  /** The documents that are missing or have run out, as words. */
  problems: string[];
  /** The contractor's version after the change, which makes each notice unique to its change. */
  version: number;
}

const dayOf = (value: Date) => value.toISOString().slice(0, 10);

/**
 * Suspends approved contractors who no longer hold a current copy of a document they must have, and brings back the
 * ones that were suspended for that once they do again. A contractor suspended by a person is left alone. Safe to
 * repeat. Returns what changed, and records each change in the audit log.
 */
export async function evaluateContractors(
  tx: Tx,
  tenantId: string,
  today: string,
  only?: string,
): Promise<ContractorStatusChange[]> {
  const rows = await tx.contractor.findMany({
    where: {
      tenantId,
      ...(only ? { id: only } : {}),
      OR: [{ status: 'approved' }, { status: 'suspended', suspendedReason: { in: ['insurance', 'accreditation'] } }],
    },
    select: {
      id: true,
      name: true,
      status: true,
      requiredDocuments: true,
      // A document the contractor added and staff haven't accepted yet doesn't count.
      documents: { where: { pendingCheck: false }, select: { typeKey: true, expiresOn: true } },
    },
    orderBy: { id: 'asc' },
  });
  const changes: ContractorStatusChange[] = [];
  for (const row of rows) {
    const problems = documentProblems(
      row.requiredDocuments,
      row.documents.map(({ typeKey, expiresOn }) => ({ typeKey, expiresOn: expiresOn ? dayOf(expiresOn) : null })),
      today,
    );
    if (row.status === 'approved' && problems.length > 0) {
      const reason = problems.some(
        ({ typeKey }) => CONTRACTOR_DOCUMENT_TYPES[typeKey as ContractorDocumentType]?.group === 'insurance',
      )
        ? 'insurance'
        : 'accreditation';
      const updated = await tx.contractor.update({
        where: { id: row.id },
        data: { status: 'suspended', suspendedReason: reason, suspendedAt: new Date(), version: { increment: 1 } },
        select: { version: true },
      });
      changes.push({
        contractorId: row.id,
        name: row.name,
        to: 'suspended',
        reason,
        problems: problems.map(({ label, problem }) => `${label} (${problem})`),
        version: updated.version,
      });
    } else if (row.status === 'suspended' && problems.length === 0) {
      const updated = await tx.contractor.update({
        where: { id: row.id },
        data: { status: 'approved', suspendedReason: null, suspendedAt: null, version: { increment: 1 } },
        select: { version: true },
      });
      changes.push({
        contractorId: row.id,
        name: row.name,
        to: 'approved',
        reason: null,
        problems: [],
        version: updated.version,
      });
    }
  }
  for (const change of changes) {
    await tx.auditEvent.create({
      data: {
        tenantId,
        action: change.to === 'suspended' ? 'contractor.auto_suspend' : 'contractor.auto_reinstate',
        entityType: 'contractor',
        entityId: change.contractorId,
        changes: { reason: change.reason, problems: change.problems },
      },
    });
  }
  return changes;
}

/** Tells the people who manage contractors about each change, once each. A no-op when nothing changed. */
export async function announceContractorChanges(
  tx: Tx,
  tenantId: string,
  changes: readonly ContractorStatusChange[],
): Promise<void> {
  if (changes.length === 0) return;
  const roles = await tx.role.findMany({
    where: { tenantId, permissions: { has: 'contractors.manage' } },
    select: { key: true },
  });
  const managers = await tx.membership.findMany({
    where: { tenantId, status: 'active', role: { in: roles.map(({ key }) => key) } },
    select: { id: true, account: { select: { email: true } } },
  });
  if (!managers.length) return;
  for (const change of changes) {
    const created = await tx.notification.createManyAndReturn({
      data: managers.map((member) => ({
        tenantId,
        recipientId: member.id,
        recipientEmail: member.account.email,
        eventKey: `contractor.status:${change.contractorId}:${change.version}:${member.id}`,
        title: change.to === 'suspended' ? 'Contractor suspended' : 'Contractor reinstated',
        body:
          change.to === 'suspended'
            ? `${change.name} was suspended and can’t be given new jobs: ${change.problems.join(', ')}.`
            : `${change.name} has its documents in date again and can be given jobs.`,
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
