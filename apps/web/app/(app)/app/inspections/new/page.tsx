import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { can, feature, localDate } from '@fmstead/shared';
import { inspectionPlaces, inspectionTemplates } from '@/lib/inspections';
import { currentUser } from '@/lib/session';
import { StartForm } from './start-form';

export const metadata: Metadata = { title: 'Start an inspection' };

export default async function StartInspectionPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.manage')) redirect('/app/inspections');
  const [templates, places] = await Promise.all([inspectionTemplates(), inspectionPlaces()]);
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <Link href="/app/inspections">Inspections and audits</Link>
          <h1 className="page-title">Start an inspection</h1>
          <p className="page-sub">Choose a form and a place. The form is copied, so later edits do not change it.</p>
        </div>
      </div>
      <StartForm
        templates={templates.map(({ id, name }) => ({ id, name }))}
        places={places}
        today={localDate(new Date(), 'Europe/London')}
      />
    </div>
  );
}
