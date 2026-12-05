import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { contractorList } from '@/lib/contractors';
import { safetyPlaces } from '@/lib/safety';
import { currentUser } from '@/lib/session';
import { RamsForm } from '../../rams-form';

export const metadata: Metadata = { title: 'Write a RAMS' };

export default async function NewRamsPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'health_safety') || !can(user, 'rams.manage')) notFound();
  const canSeeContractors = feature(user.entitlements, 'contractors') && can(user, 'contractors.read');
  const [places, directory] = await Promise.all([
    safetyPlaces(),
    canSeeContractors ? contractorList().catch(() => null) : null,
  ]);
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/safety?view=rams">Health &amp; safety · RAMS</Link>
          </p>
          <h1 className="page-title">Write a RAMS</h1>
        </div>
      </div>
      <RamsForm places={places} contractors={(directory?.items ?? []).map((c) => ({ id: c.id, name: c.name }))} />
    </div>
  );
}
