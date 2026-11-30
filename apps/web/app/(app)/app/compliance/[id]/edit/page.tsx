import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { complianceRequirement, complianceResponsibleOptions } from '@/lib/compliance';
import { currentUser } from '@/lib/session';
import { RequirementEditForm } from '../../requirement-edit-form';

export const metadata: Metadata = { title: 'Edit a compliance requirement' };

export default async function EditRequirementPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance_basic') || !can(user, 'compliance.manage')) notFound();
  const { id } = await params;
  const item = await complianceRequirement(id);
  if (!item) notFound();
  const options = await complianceResponsibleOptions();
  // Keep the current person in the list even if they no longer qualify, so saving never clears them by accident.
  const people =
    item.responsible && !options.some((p) => p.id === item.responsible!.id)
      ? [...options, { id: item.responsible.id, name: item.responsible.name, role: 'no longer has access' }]
      : options;

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/compliance?view=register">Compliance</Link> /{' '}
            <Link href={`/app/compliance/${item.id}`}>
              {item.type.name} · {item.location.name}
            </Link>
          </p>
          <h1 className="page-title">Edit requirement</h1>
          <p className="page-sub">
            The check and the place stay as they are. To change them, take this requirement off the register and add a
            new one.
          </p>
        </div>
      </div>
      <section className="card">
        <RequirementEditForm
          id={item.id}
          version={item.version}
          responsibleId={item.responsible?.id ?? null}
          people={people}
          values={{
            contractorName: item.contractorName ?? '',
            firstDueOn: item.firstDueOn ? item.firstDueOn.slice(0, 10) : '',
            notes: item.notes ?? '',
            notApplicable: item.notApplicable,
            notApplicableWhy: item.notApplicableWhy ?? '',
          }}
        />
      </section>
    </div>
  );
}
