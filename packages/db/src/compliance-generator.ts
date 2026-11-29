import { createHash } from 'node:crypto';
import {
  complianceNeedsAction,
  complianceStatus,
  endOfLocalDay,
  REMEDIAL_OPEN,
  type ComplianceResult,
  type RemedialStatus,
} from '@fmstead/shared';
import type { Tx } from './index';
import { nextNumber } from './numbering';
import { PPM_TIME_ZONE } from './ppm-generator';

const BATCH = 200;
const TITLE_LIMIT = 160;
/** The job states that mean the work is still to do. A closed or cancelled job no longer stands for the requirement. */
const JOB_FINISHED = ['completed', 'verified', 'closed', 'cancelled'];

const dayOf = (value: Date) => value.toISOString().slice(0, 10);
const asDate = (value: string) => new Date(value + 'T00:00:00Z');
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

export interface ComplianceGenerateResult {
  created: number;
  /** Requirements looked at that raised nothing: in date, not applicable, or already with a job. */
  skipped: number;
  jobs: string[];
}

/**
 * Raises a work order for each compliance requirement that is due soon or overdue and has no open job for it, so the
 * check is booked ahead of its due day. Safe to run again and again: one job per requirement and due day, and none
 * while an earlier one is still open. Call it inside a `withTenant` transaction. `today` is a calendar day in the UK.
 */
export async function generateComplianceJobs(
  tx: Tx,
  options: { tenantId: string; today: string },
): Promise<ComplianceGenerateResult> {
  const { tenantId, today } = options;
  // The same lock the API and the planned maintenance generator take, so job numbers are never raced.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'work_orders:' + tenantId}))`;
  const result: ComplianceGenerateResult = { created: 0, skipped: 0, jobs: [] };
  let after: string | undefined;
  for (;;) {
    const rows = await tx.complianceRequirement.findMany({
      where: {
        tenantId,
        active: true,
        notApplicable: false,
        type: { active: true },
        location: { status: 'open' },
        OR: [{ assetId: null }, { asset: { status: { not: 'decommissioned' } } }],
        ...(after ? { id: { gt: after } } : {}),
      },
      include: {
        type: true,
        location: { select: { id: true, name: true } },
        asset: { select: { number: true, name: true } },
        certificates: { orderBy: [{ issuedOn: 'desc' }, { createdAt: 'desc' }], take: 1 },
        remedials: { select: { status: true } },
        workOrders: { where: { status: { notIn: JOB_FINISHED } }, select: { id: true }, take: 1 },
      },
      orderBy: { id: 'asc' },
      take: BATCH,
    });
    for (const row of rows) {
      const latest = row.certificates[0];
      const state = complianceStatus(
        {
          notApplicable: false,
          firstDueOn: row.firstDueOn ? dayOf(row.firstDueOn) : null,
          frequencyMonths: row.type.frequencyMonths,
          warnDays: row.type.warnDays,
          latest: latest
            ? {
                issuedOn: dayOf(latest.issuedOn),
                expiresOn: latest.expiresOn ? dayOf(latest.expiresOn) : null,
                result: latest.result as ComplianceResult,
              }
            : null,
          openRemedials: row.remedials.filter((r) => REMEDIAL_OPEN.includes(r.status as RemedialStatus)).length,
        },
        today,
      );
      if (!complianceNeedsAction(state, row.type.warnDays, today) || row.workOrders.length) {
        result.skipped += 1;
        continue;
      }
      // The day the job is for: the date the check falls due (even once past, so a finished job that was not followed
      // by a certificate is not raised again each day). With no date at all it is the day the requirement was
      // registered, which never changes, and the job is due today.
      const dueOn = state.dueOn ?? dayOf(row.createdAt);
      const fixOn = state.dueOn ?? today;
      if (
        await tx.workOrder.findFirst({
          where: { tenantId, complianceRequirementId: row.id, complianceDueOn: asDate(dueOn) },
          select: { id: true },
        })
      ) {
        result.skipped += 1;
        continue;
      }
      const site = await tx.locationPath.findFirst({
        where: { tenantId, descendantId: row.locationId, ancestor: { kind: 'site' } },
        select: { ancestor: { select: { siteCalendar: true } } },
      });
      const zone = (site?.ancestor.siteCalendar as { timeZone?: string } | null)?.timeZone ?? PPM_TIME_ZONE;
      const subject = row.asset ? `${row.asset.number} ${row.asset.name}` : row.location.name;
      const overdue = state.status === 'overdue';
      const description = [
        `${row.type.name} is ${overdue ? 'overdue' : 'due'} for ${subject}${state.dueOn ? ` (${overdue ? 'was due' : 'due'} ${state.dueOn})` : ''}.`,
        row.type.legislation ? `Legislation: ${row.type.legislation}` : null,
        row.contractorName ? `Contractor: ${row.contractorName}` : null,
        'Record the certificate on the compliance register when the check is done.',
      ]
        .filter(Boolean)
        .join('\n\n');
      const job = await tx.workOrder.create({
        data: {
          tenantId,
          number: await nextNumber(tx, tenantId, 'work_order'),
          type: 'compliance',
          title: `${row.type.name} · ${subject}`.slice(0, TITLE_LIMIT),
          description,
          // Left for someone to assign: the person responsible is accountable for the requirement, and is not always
          // someone who does jobs.
          status: 'logged',
          locationId: row.locationId,
          assetId: row.assetId,
          impact: 3,
          urgency: 3,
          priority: overdue ? 2 : 3,
          fixDueAt: endOfLocalDay(fixOn, zone),
          complianceRequirementId: row.id,
          complianceDueOn: asDate(dueOn),
          currency: 'GBP',
          submissionKey: `compliance:${row.id}:${dueOn}`,
          submissionHash: hash(`compliance:${row.id}:${dueOn}`),
        },
      });
      await tx.workOrderEntry.create({
        data: {
          tenantId,
          workOrderId: job.id,
          kind: 'system',
          body: `Raised from the compliance register, ${row.type.name}, due ${dueOn}`,
        },
      });
      await tx.auditEvent.create({
        data: {
          tenantId,
          entityType: 'work_order',
          entityId: job.id,
          action: 'compliance.generate',
          changes: { requirementId: row.id, type: row.type.name, dueOn },
        },
      });
      result.created += 1;
      result.jobs.push(job.id);
    }
    if (rows.length < BATCH) break;
    after = rows.at(-1)!.id;
  }
  return result;
}
