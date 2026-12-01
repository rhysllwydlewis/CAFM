import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { currentUser } from '@/lib/session';
import { ContractorForm } from '../contractor-form';
import { BLANK_CONTRACTOR } from '../contractor-form-values';

export const metadata: Metadata = { title: 'Add a contractor' };

export default async function NewContractorPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'contractors.manage')) notFound();
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/contractors">Contractors</Link>
          </p>
          <h1 className="page-title">Add a contractor</h1>
          <p className="page-sub">
            Start with the company’s details. Add its insurance and accreditations from its page, then approve it to
            give it jobs.
          </p>
        </div>
      </div>
      <section className="card">
        <ContractorForm initial={BLANK_CONTRACTOR} />
      </section>
    </div>
  );
}
