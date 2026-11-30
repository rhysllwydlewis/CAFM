import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { complianceChoices, complianceResponsibleOptions, complianceTypes } from '@/lib/compliance';
import { currentUser } from '@/lib/session';
import { RequirementForm } from '../requirement-form';

export const metadata: Metadata = { title: 'Add a compliance requirement' };

export default async function NewRequirementPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance_basic') || !can(user, 'compliance.manage')) notFound();
  const [types, choices, people] = await Promise.all([
    complianceTypes(),
    complianceChoices(),
    complianceResponsibleOptions(),
  ]);

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/compliance?view=register">Compliance</Link>
          </p>
          <h1 className="page-title">Add a requirement</h1>
          <p className="page-sub">Say which check applies where. Record the certificates once it has been done.</p>
        </div>
      </div>
      <section className="card">
        {types.length === 0 ? (
          <p className="card-b muted">There are no compliance types yet. Install the UK library first.</p>
        ) : (
          <RequirementForm
            types={types.map((t) => ({ id: t.id, name: t.name, appliesTo: t.appliesTo }))}
            places={choices.places}
            assets={choices.assets}
            people={people}
          />
        )}
      </section>
    </div>
  );
}
