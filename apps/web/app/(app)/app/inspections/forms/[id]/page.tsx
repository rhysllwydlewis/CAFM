import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { inspectionTemplate } from '@/lib/inspections';
import { currentUser } from '@/lib/session';
import { FormBuilder } from '../form-builder';

export const metadata: Metadata = { title: 'Edit inspection form' };

export default async function EditFormPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.manage')) redirect('/app/inspections');
  const template = await inspectionTemplate((await params).id);
  if (!template) notFound();
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <Link href="/app/inspections/forms">Inspection forms</Link>
          <h1 className="page-title">{template.name}</h1>
          <p className="page-sub">
            Template v{template.version} · {template.inspectionCount}{' '}
            {template.inspectionCount === 1 ? 'inspection' : 'inspections'} so far
          </p>
        </div>
      </div>
      <FormBuilder template={template} />
    </div>
  );
}
