import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { contractDetail } from '@/lib/contracts';
import { contractKpis } from '@/lib/contract-performance';
import { currentUser } from '@/lib/session';
import { KpiManager } from '../../kpi-manager';

export const metadata: Metadata = { title: 'KPIs' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contracts') || !can(user, 'contracts.manage')) notFound();
  const contract = await contractDetail((await params).id);
  if (!contract || contract.status === 'terminated') notFound();
  const kpis = (await contractKpis(contract.id)) ?? [];
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/contracts">Contracts &amp; SLAs</Link> /{' '}
            <Link href={`/app/contracts/${contract.id}`}>{contract.name}</Link>
          </p>
          <h1 className="page-title">KPIs</h1>
          <p className="page-sub">
            The measures this contract is held to, worked out each month from the jobs or typed in.
          </p>
        </div>
      </div>
      <KpiManager contractId={contract.id} kpis={kpis} />
    </div>
  );
}
