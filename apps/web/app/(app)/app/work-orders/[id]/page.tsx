import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { contractorList } from '@/lib/contractors';
import { permitList } from '@/lib/safety';
import { currentUser } from '@/lib/session';
import { workOrderCosts, workOrderForms, workOrderRecord } from '@/lib/work-orders';
import { WorkOrderDetail } from '../work-order-detail';

export const metadata: Metadata = { title: 'Work order' };

export default async function WorkOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'work_orders') || !can(user, 'work_orders.read')) redirect('/app/work-orders');
  const { id } = await params;
  const record = await workOrderRecord(id);
  if (!record) notFound();
  const canEdit = can(user, 'work_orders.edit');
  const seesCosts = can(user, 'costs.read');
  // Companies from the contractor directory that can be given the job.
  const companies =
    can(user, 'work_orders.assign') && can(user, 'contractors.read') && feature(user.entitlements, 'contractors')
      ? (await contractorList({ status: 'approved' })).items.map(({ id: companyId, name, contactEmail }) => ({
          id: companyId,
          name,
          hasEmail: Boolean(contactEmail),
        }))
      : [];
  const permits =
    can(user, 'safety.read') && feature(user.entitlements, 'health_safety')
      ? await permitList({ workOrderId: id }).catch(() => undefined)
      : undefined;
  return (
    <WorkOrderDetail
      record={record}
      canEdit={canEdit}
      canAssign={can(user, 'work_orders.assign')}
      canNote={canEdit || can(user, 'work_orders.close')}
      showRequest={can(user, 'requests.read') && feature(user.entitlements, 'helpdesk')}
      now={Date.now()}
      costs={seesCosts ? await workOrderCosts(id) : undefined}
      canEditCosts={canEdit && seesCosts}
      ratesEnabled={feature(user.entitlements, 'contracts')}
      forms={await workOrderForms(id, canEdit)}
      memberId={user.membershipId}
      companies={companies}
      permits={permits}
    />
  );
}
