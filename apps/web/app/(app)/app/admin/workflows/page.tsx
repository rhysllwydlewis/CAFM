import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { builtInWorkflow, can, feature, type BuiltInWorkflow, type BuiltInWorkflowType } from '@fmstead/shared';
import { currentUser } from '@/lib/session';
import { apiGet } from '@/lib/api';
import { WorkflowEditor } from './workflow-editor';

export const metadata: Metadata = { title: 'Workflows' };

export interface SavedWorkflow extends BuiltInWorkflow {
  version: number;
}

async function load(type: BuiltInWorkflowType): Promise<SavedWorkflow | null> {
  const response = await apiGet(`/config/workflows/${type}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Could not load this page.');
  return response.json() as Promise<SavedWorkflow>;
}

export default async function AdminWorkflowsPage() {
  const user = await currentUser();
  if (!can(user, 'settings.manage')) redirect('/app');
  if (!feature(user.entitlements, 'workflows')) {
    return (
      <section className="card" aria-labelledby="workflows-title">
        <div className="card-h">
          <h2 className="card-t" id="workflows-title">
            Workflows
          </h2>
        </div>
        <p className="card-b muted">Changing statuses and moves comes with workflows, which is not on your plan.</p>
      </section>
    );
  }
  const [workOrder, request] = await Promise.all([load('work_order'), load('request')]);
  return (
    <WorkflowEditor
      initial={{
        work_order: { saved: workOrder, standard: builtInWorkflow('work_order') },
        request: { saved: request, standard: builtInWorkflow('request') },
      }}
    />
  );
}
