import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { contractDetail } from '@/lib/contracts';
import { contractExclusions } from '@/lib/contract-performance';
import { currentUser } from '@/lib/session';
import { ExclusionsManager } from '../../exclusions-manager';

export const metadata: Metadata = { title: 'Exclusions' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contracts') || !can(user, 'contracts.manage')) notFound();
  const contract = await contractDetail((await params).id);
  if (!contract || contract.status === 'terminated') notFound();
  const exclusions = (await contractExclusions(contract.id)) ?? [];
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/contracts">Contracts &amp; SLAs</Link> /{' '}
            <Link href={`/app/contracts/${contract.id}`}>{contract.name}</Link>
          </p>
          <h1 className="page-title">Exclusions</h1>
          <p className="page-sub">Jobs and days left out of the measures, with the reason for each.</p>
        </div>
      </div>
      <ExclusionsManager contractId={contract.id} exclusions={exclusions} />
    </div>
  );
}
