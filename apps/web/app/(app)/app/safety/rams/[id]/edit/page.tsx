import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { ramsRecord } from '@/lib/safety';
import { currentUser } from '@/lib/session';
import { RamsForm } from '../../../rams-form';

export const metadata: Metadata = { title: 'Edit a RAMS draft' };

export default async function EditRamsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'health_safety') || !can(user, 'rams.manage')) notFound();
  const rams = await ramsRecord((await params).id);
  const latest = rams?.versions.find((v) => v.version === rams.latestVersion);
  if (!rams || rams.status === 'retired' || latest?.status !== 'draft') notFound();
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href={`/app/safety/rams/${rams.id}`}>
              {rams.number} · {rams.title}
            </Link>
          </p>
          <h1 className="page-title">Edit version {latest.version}</h1>
        </div>
      </div>
      <RamsForm places={[]} contractors={[]} rams={rams} />
    </div>
  );
}
