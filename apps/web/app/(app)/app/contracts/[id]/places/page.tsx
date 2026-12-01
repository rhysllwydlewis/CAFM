import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { contractDetail, contractPlaces } from '@/lib/contracts';
import { currentUser } from '@/lib/session';
import { PlacesEditor } from '../../places-editor';

export const metadata: Metadata = { title: 'Places a contract covers' };

export default async function PlacesPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contracts') || !can(user, 'contracts.manage')) notFound();
  const contract = await contractDetail((await params).id);
  if (!contract || contract.status === 'terminated') notFound();
  const places = await contractPlaces();
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/contracts">Contracts &amp; SLAs</Link> /{' '}
            <Link href={`/app/contracts/${contract.id}`}>{contract.name}</Link>
          </p>
          <h1 className="page-title">Places covered</h1>
          <p className="page-sub">Choose the sites or buildings the contract covers.</p>
        </div>
      </div>
      <section className="card">
        <PlacesEditor
          id={contract.id}
          version={contract.version}
          places={places}
          chosen={contract.locations.map(({ id, name, kind }) => ({ id, name, kind }))}
        />
      </section>
    </div>
  );
}
