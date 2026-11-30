import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { inspectionPlaces, roundAssignees } from '@/lib/inspections';
import { currentUser } from '@/lib/session';
import { RoundForm } from './round-form';

export const metadata: Metadata = { title: 'Add a building round' };

export default async function NewRoundPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.manage')) {
    redirect('/app/inspections/rounds');
  }
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <Link href="/app/inspections/rounds">Building rounds</Link>
          <h1 className="page-title">Add a building round</h1>
          <p className="page-sub">Name the stops in walking order. Each gets a label to print and fix in place.</p>
        </div>
      </div>
      <RoundForm places={await inspectionPlaces()} assignees={await roundAssignees()} />
    </div>
  );
}
