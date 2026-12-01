import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { contractOwnerOptions } from '@/lib/contracts';
import { currentUser } from '@/lib/session';
import { ContractForm } from '../contract-form';
import { BLANK_CONTRACT } from '../contract-form-values';

export const metadata: Metadata = { title: 'Add a contract' };

export default async function NewContractPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contracts') || !can(user, 'contracts.manage')) notFound();
  const owners = await contractOwnerOptions();
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/contracts">Contracts &amp; SLAs</Link>
          </p>
          <h1 className="page-title">Add a contract</h1>
          <p className="page-sub">
            Start with the details. Then set its service levels and the places it covers from the contract’s page.
          </p>
        </div>
      </div>
      <section className="card">
        <ContractForm initial={BLANK_CONTRACT} owners={owners} statuses={['draft', 'active']} />
      </section>
    </div>
  );
}
