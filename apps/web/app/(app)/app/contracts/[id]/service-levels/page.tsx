import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { contractDetail } from '@/lib/contracts';
import { currentUser } from '@/lib/session';
import { ServiceLevelsEditor } from '../../service-levels-editor';
import styles from '../../contracts.module.css';

export const metadata: Metadata = { title: 'Contract service levels' };

export default async function ServiceLevelsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contracts') || !can(user, 'contracts.manage')) notFound();
  const contract = await contractDetail((await params).id);
  if (!contract || contract.status === 'terminated') notFound();
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/contracts">Contracts &amp; SLAs</Link> /{' '}
            <Link href={`/app/contracts/${contract.id}`}>{contract.name}</Link>
          </p>
          <h1 className="page-title">Service levels</h1>
          <p className="page-sub">
            The times this contract promises for each priority.
            {can(user, 'settings.manage') && (
              <>
                {' '}
                The priority names are the organisation’s own and are changed in{' '}
                <Link className={styles.inlineLink} href="/app/admin/terminology">
                  Terminology
                </Link>
                .
              </>
            )}
          </p>
        </div>
      </div>
      <section className="card">
        <ServiceLevelsEditor id={contract.id} version={contract.version} rows={contract.slas} />
      </section>
    </div>
  );
}
