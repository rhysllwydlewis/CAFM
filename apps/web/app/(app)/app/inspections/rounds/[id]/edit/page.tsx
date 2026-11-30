import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { assetsInPlace, inspectionPlaces, inspectionRound, roundAssignees } from '@/lib/inspections';
import { currentUser } from '@/lib/session';
import { EditRoundForm } from './edit-round-form';

export const metadata: Metadata = { title: 'Edit building round' };

export default async function EditRoundPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  const { id } = await params;
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.manage')) {
    redirect(`/app/inspections/rounds/${id}`);
  }
  const round = await inspectionRound(id);
  if (!round) notFound();
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <Link href={`/app/inspections/rounds/${round.id}`}>{round.name}</Link>
          <h1 className="page-title">Edit building round</h1>
          <p className="page-sub">
            Keep a stop's line to keep its printed label working. A line you remove retires that stop.
          </p>
        </div>
      </div>
      <EditRoundForm
        round={round}
        places={await inspectionPlaces()}
        assignees={await roundAssignees()}
        assets={await assetsInPlace(round.locationId)}
      />
    </div>
  );
}
