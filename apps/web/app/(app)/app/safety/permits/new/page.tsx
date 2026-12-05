import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { ramsList, safetyPlaces } from '@/lib/safety';
import { currentUser } from '@/lib/session';
import { PermitForm } from '../../permit-form';

export const metadata: Metadata = { title: 'Request a permit' };

export default async function NewPermitPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'health_safety') || !can(user, 'permit.manage')) notFound();
  const [places, rams] = await Promise.all([safetyPlaces(), ramsList({ status: 'approved' })]);
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/safety">Health &amp; safety</Link>
          </p>
          <h1 className="page-title">Request a permit</h1>
        </div>
      </div>
      <PermitForm places={places} ramsChoices={rams.map((r) => ({ id: r.id, name: `${r.number} · ${r.title}` }))} />
    </div>
  );
}
