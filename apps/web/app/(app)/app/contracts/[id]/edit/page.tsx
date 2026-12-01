import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature, type ContractStatus } from '@fmstead/shared';
import { contractDetail, contractOwnerOptions } from '@/lib/contracts';
import { currentUser } from '@/lib/session';
import { ContractForm } from '../../contract-form';
import { formValues } from '../../contract-form-values';

export const metadata: Metadata = { title: 'Edit a contract' };

const NEXT: Record<ContractStatus, ContractStatus[]> = {
  draft: ['draft', 'active', 'terminated'],
  active: ['active', 'terminated'],
  terminated: ['terminated'],
};

export default async function EditContractPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contracts') || !can(user, 'contracts.manage')) notFound();
  const { id } = await params;
  const contract = await contractDetail(id);
  if (!contract) notFound();
  const owners = await contractOwnerOptions();
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/contracts">Contracts &amp; SLAs</Link> /{' '}
            <Link href={`/app/contracts/${contract.id}`}>{contract.name}</Link>
          </p>
          <h1 className="page-title">Edit contract</h1>
          {contract.status === 'terminated' && <p className="page-sub">A terminated contract can’t be changed.</p>}
        </div>
      </div>
      <section className="card">
        {contract.status === 'terminated' ? (
          <p className="card-b muted">
            <Link href={`/app/contracts/${contract.id}`}>Back to the contract</Link>
          </p>
        ) : (
          <ContractForm
            id={contract.id}
            version={contract.version}
            initial={formValues(contract)}
            owners={owners}
            statuses={NEXT[contract.status]}
          />
        )}
      </section>
    </div>
  );
}
