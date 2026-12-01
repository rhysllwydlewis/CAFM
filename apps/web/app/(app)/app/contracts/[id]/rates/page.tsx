import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { contractDetail } from '@/lib/contracts';
import { sorLibraries } from '@/lib/sor';
import { currentUser } from '@/lib/session';
import { ContractRatesForm } from '../../contract-rates-form';
import styles from '../../contracts.module.css';

export const metadata: Metadata = { title: 'Contract rates' };

export default async function ContractRatesPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contracts') || !can(user, 'contracts.manage')) notFound();
  const contract = await contractDetail((await params).id);
  if (!contract || contract.status === 'terminated') notFound();
  const libraries = (await sorLibraries()) ?? [];
  // Only schedules in the contract's currency can be used.
  const usable = libraries.filter((library) => library.currency === contract.currency);
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/contracts">Contracts &amp; SLAs</Link> /{' '}
            <Link href={`/app/contracts/${contract.id}`}>{contract.name}</Link>
          </p>
          <h1 className="page-title">Schedule of rates</h1>
          <p className="page-sub">
            The rates jobs under this contract are priced from.{' '}
            <Link className={styles.inlineLink} href="/app/contracts/rates">
              Manage the schedules
            </Link>
            .
          </p>
        </div>
      </div>
      <section className="card">
        <ContractRatesForm
          id={contract.id}
          version={contract.version}
          libraryId={contract.sorLibrary?.id ?? null}
          adjustmentBps={contract.sorAdjustmentBps}
          libraries={usable.map(({ id, name, currency }) => ({ id, name, currency }))}
        />
      </section>
    </div>
  );
}
