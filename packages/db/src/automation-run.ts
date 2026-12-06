import {
  MAX_RUNS_PER_RECORD_PER_HOUR,
  automationRuleInput,
  evaluateRule,
  type Action,
  type AutomationEntityType,
  type AutomationTrigger,
} from '@fmstead/config-engine';
import { eligibleTechnician } from './eligibility';
import type { Tx } from './index';
import { resolveEntitlements } from '@fmstead/shared';

type RunEvent = {
  tenantId: string;
  entityType: AutomationEntityType;
  entityId: string;
  trigger: AutomationTrigger;
  /** Rules already run in this chain, oldest first. */
  chain?: string[];
};

type Loaded = {
  record: Record<string, unknown>;
  assigneeId: string | null;
  locationId: string;
  number: string;
};

async function load(tx: Tx, e: RunEvent): Promise<Loaded | null> {
  const where = { tenantId: e.tenantId, id: e.entityId };
  const row =
    e.entityType === 'request' ? await tx.serviceRequest.findFirst({ where }) : await tx.workOrder.findFirst({ where });
  if (!row) return null;
  return {
    record: {
      number: row.number,
      title: row.title,
      description: row.description,
      status: row.status,
      priority: row.priority,
      impact: row.impact,
      urgency: row.urgency,
      assigneeId: row.assigneeId,
      locationId: row.locationId,
      assetId: row.assetId,
      custom: row.custom,
    },
    assigneeId: row.assigneeId,
    locationId: row.locationId,
    number: row.number,
  };
}

/** Does one action and says in a sentence what it did, for the run history. Never throws for a bad value. */
async function perform(
  tx: Tx,
  e: RunEvent,
  rule: { id: string; name: string },
  runId: string,
  rec: Loaded,
  action: Action,
  index: number,
): Promise<{ text: string; changed: boolean }> {
  const { tenantId, entityId } = e;
  const request = e.entityType === 'request';
  if (action.type === 'add_note') {
    // Internal, so a requester never sees an automation note.
    if (request)
      await tx.requestEntry.create({
        data: { tenantId, requestId: entityId, kind: 'system', body: action.text, internal: true },
      });
    else
      await tx.workOrderEntry.create({
        data: { tenantId, workOrderId: entityId, kind: 'system', body: action.text, internal: true },
      });
    return { text: 'Added an internal note.', changed: false };
  }
  if (action.type === 'notify') {
    const wanted = action.recipients.length > 0 ? action.recipients : rec.assigneeId ? [rec.assigneeId] : [];
    if (wanted.length === 0) return { text: 'Nobody to tell: the record has no assignee.', changed: false };
    const members = await tx.membership.findMany({
      where: { tenantId, id: { in: wanted }, status: 'active' },
      select: { id: true },
    });
    if (members.length === 0) return { text: 'Nobody to tell: no active recipient found.', changed: false };
    const created = await tx.notification.createManyAndReturn({
      data: members.map((m) => ({
        tenantId,
        recipientId: m.id,
        ...(request ? { requestId: entityId } : { workOrderId: entityId }),
        eventKey: `automation:${runId}:${index}:${m.id}`,
        title: `${rule.name}: ${rec.number}`,
        body: action.message,
      })),
      select: { id: true },
    });
    await tx.outboxMessage.createMany({
      data: created.map(({ id }) => ({ tenantId, topic: 'notification.deliver', payload: { notificationId: id } })),
    });
    return { text: `Told ${created.length} ${created.length === 1 ? 'person' : 'people'}.`, changed: false };
  }
  // set_field: only the fields the rule input allows, and only values the record accepts.
  if (action.field === 'priority') {
    const value = action.value;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 4)
      return { text: 'Skipped: priority must be 1 to 4.', changed: false };
    if (request)
      await tx.serviceRequest.update({
        where: { id: entityId },
        data: { priority: value, version: { increment: 1 } },
      });
    else await tx.workOrder.update({ where: { id: entityId }, data: { priority: value, version: { increment: 1 } } });
    return { text: `Set priority to ${value}.`, changed: true };
  }
  if (action.field === 'assigneeId' && !request) {
    const value = action.value;
    if (value !== null && typeof value !== 'string') return { text: 'Skipped: no assignee given.', changed: false };
    if (value !== null && !(await eligibleTechnician(tx, tenantId, value, rec.locationId)))
      return { text: 'Skipped: that person cannot take jobs at this location.', changed: false };
    // Taking a job back from a contractor needs the manual assignment steps, so a rule leaves those jobs alone.
    if (value !== null) {
      const held = await tx.workOrder.findFirst({
        where: { tenantId, id: entityId },
        select: { contractorId: true, contractors: { where: { revokedAt: null }, select: { id: true } } },
      });
      if (held?.contractorId || (held?.contractors.length ?? 0) > 0)
        return { text: 'Skipped: a contractor has this job.', changed: false };
    }
    await tx.workOrder.update({
      where: { id: entityId },
      data: { assigneeId: value, version: { increment: 1 } },
    });
    rec.assigneeId = value;
    return { text: value ? 'Assigned the work order.' : 'Cleared the assignee.', changed: true };
  }
  return { text: `Skipped: "${action.field}" cannot be set.`, changed: false };
}

/**
 * Runs the organisation's switched-on rules for something that just happened to a request or work order, in the
 * caller's transaction (so a failure rolls the change back with it). Every rule that applies leaves a run in
 * the history. A rule that changes the record starts the "updated" rules, with loop protection.
 */
export async function runAutomation(tx: Tx, e: RunEvent): Promise<boolean> {
  let anyChange = false;
  // Saved rules stop running when the plan no longer includes workflows.
  const tenant = await tx.tenant.findFirst({ where: { id: e.tenantId }, include: { entitlements: true } });
  if (!tenant || !resolveEntitlements(tenant.plan, tenant.entitlements).features.includes('workflows')) return false;
  const rules = await tx.automationRule.findMany({
    where: { tenantId: e.tenantId, entityType: e.entityType, trigger: e.trigger, enabled: true },
    orderBy: { createdAt: 'asc' },
  });
  if (rules.length === 0) return false;
  const chain = e.chain ?? [];
  const since = new Date(Date.now() - 3600_000);
  for (const row of rules) {
    const parsed = automationRuleInput.safeParse(row);
    if (!parsed.success) continue;
    const rec = await load(tx, e);
    if (!rec) return anyChange;
    const recentRuns = await tx.automationRun.count({
      where: {
        tenantId: e.tenantId,
        ruleId: row.id,
        entityId: e.entityId,
        mode: 'live',
        outcome: 'matched',
        createdAt: { gte: since },
      },
    });
    const result = evaluateRule(
      { id: row.id, ...parsed.data },
      { entityType: e.entityType, entityId: e.entityId, trigger: e.trigger, record: rec.record, chain },
      Math.min(recentRuns, MAX_RUNS_PER_RECORD_PER_HOUR),
    );
    if (result.outcome === 'not_applicable') continue;
    const run = await tx.automationRun.create({
      data: {
        tenantId: e.tenantId,
        ruleId: row.id,
        mode: 'live',
        entityType: e.entityType,
        entityId: e.entityId,
        trigger: e.trigger,
        outcome: result.outcome,
        depth: chain.length,
        details: JSON.parse(JSON.stringify({ conditions: result.conditions, reason: result.reason })),
      },
    });
    if (result.outcome !== 'matched') continue;
    const done: string[] = [];
    let changed = false;
    for (const [index, action] of result.actions.entries()) {
      const r = await perform(tx, e, row, run.id, rec, action, index);
      done.push(r.text);
      changed ||= r.changed;
    }
    await tx.automationRun.update({
      where: { id: run.id },
      data: { details: JSON.parse(JSON.stringify({ conditions: result.conditions, done })) },
    });
    if (changed) {
      anyChange = true;
      await runAutomation(tx, { ...e, trigger: 'updated', chain: [...chain, row.id] });
    }
  }
  return anyChange;
}
