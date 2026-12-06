import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import type { Action, AutomationEntityType, AutomationTrigger, Condition } from '@fmstead/config-engine';
import { currentUser } from '@/lib/session';
import { apiGet } from '@/lib/api';
import { AutomationEditor } from './automation-editor';

export const metadata: Metadata = { title: 'Automation rules' };

export interface SavedRule {
  id: string;
  name: string;
  entityType: AutomationEntityType;
  trigger: AutomationTrigger;
  match: 'all' | 'any';
  conditions: Condition[];
  actions: Action[];
  enabled: boolean;
  version: number;
}

export default async function AdminAutomationPage() {
  const user = await currentUser();
  if (!can(user, 'settings.manage')) redirect('/app');
  if (!feature(user.entitlements, 'workflows')) {
    return (
      <section className="card" aria-labelledby="automation-title">
        <div className="card-h">
          <h2 className="card-t" id="automation-title">
            Automation rules
          </h2>
        </div>
        <p className="card-b muted">Automation rules come with workflows, which is not on your plan.</p>
      </section>
    );
  }
  const response = await apiGet('/config/automation');
  if (!response.ok) throw new Error('Could not load this page.');
  return <AutomationEditor initial={(await response.json()) as SavedRule[]} />;
}
