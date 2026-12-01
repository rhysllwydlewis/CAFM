import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { contractDetail } from '@/lib/contracts';

import { currentUser } from '@/lib/session';
import { MechanismForm } from '../../mechanism-form';

export const metadata: Metadata = { title: 'Performance mechanism' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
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
          <h1 className="page-title">Performance mechanism</h1>
          <p className="page-sub">The credit for each missed KPI, the monthly cap and the dispute window.</p>
        </div>
      </div>
      <section className="card">
        <MechanismForm
          id={contract.id}
          version={contract.version}
          creditBps={contract.creditBps}
          capBps={contract.capBps}
          disputeDays={contract.disputeDays}
          exclusionsNote={contract.exclusionsNote}
        />
      </section>
    </div>
  );
}
