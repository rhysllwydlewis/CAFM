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
      documents: { select: { typeKey: true, expiresOn: true } },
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
      await tx.contractor.update({
        where: { id: row.id },
        data: { status: 'suspended', suspendedReason: reason, suspendedAt: new Date(), version: { increment: 1 } },
      });
      changes.push({
        contractorId: row.id,
        name: row.name,
        to: 'suspended',
        reason,
        problems: problems.map(({ label, problem }) => `${label} (${problem})`),
      });
    } else if (row.status === 'suspended' && problems.length === 0) {
      await tx.contractor.update({
        where: { id: row.id },
        data: { status: 'approved', suspendedReason: null, suspendedAt: null, version: { increment: 1 } },
      });
      changes.push({ contractorId: row.id, name: row.name, to: 'approved', reason: null, problems: [] });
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
