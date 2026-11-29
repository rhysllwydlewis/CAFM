import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { currentUser } from '@/lib/session';
import { FormBuilder } from '../form-builder';

export const metadata: Metadata = { title: 'New inspection form' };

export default async function NewFormPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.manage')) redirect('/app/inspections');
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <Link href="/app/inspections/forms">Inspection forms</Link>
          <h1 className="page-title">New inspection form</h1>
        </div>
      </div>
      <FormBuilder />
    </div>
  );
}
