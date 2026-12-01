import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { contractorDetail } from '@/lib/contractors';
import { currentUser } from '@/lib/session';
import { ContractorForm } from '../../contractor-form';
import { formValues } from '../../contractor-form-values';

export const metadata: Metadata = { title: 'Edit contractor' };

export default async function EditContractorPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'contractors.manage')) notFound();
  const { id } = await params;
  const contractor = await contractorDetail(id);
  if (!contractor) notFound();
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/contractors">Contractors</Link> /{' '}
            <Link href={`/app/contractors/${id}`}>{contractor.name}</Link>
          </p>
          <h1 className="page-title">Edit {contractor.name}</h1>
        </div>
      </div>
      <section className="card">
        <ContractorForm id={id} version={contractor.version} initial={formValues(contractor)} />
      </section>
    </div>
  );
}
