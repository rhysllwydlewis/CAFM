import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { PPM_TIME_ZONE, recordPpmDone, withTenant, type Tx } from '@fmstead/db';
import {
  contractorStatusSchema,
  declineJobSchema,
  documentStatus,
  localDate,
  portalJobTab,
  PORTAL_JOB_TABS,
  WORK_ORDER_FIELD_STATUSES,
  WORK_ORDER_UNASSIGNABLE,
  workOrderNextStatuses,
  type PortalJob,
  type PortalOverview,
  type WorkOrderPauseReason,
  type WorkOrderStatus,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import {
  assertAccess,
  PermissionGuard,
  RequireFeature,
  RequirePermission,
  SessionGuard,
  TenantGuard,
} from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import type { AuthContext } from '../../core/session';
import { syncRequest } from './request-sync';
import { assertChecklistsAllow } from './work-order-checklists';
import { statusChange, statusEntryBody } from './work-order-records';
import { withWorkOrderWrite } from './work-order-scope';

/** What a contractor's own account may do to a job: the steps of doing it. */
const PORTAL_PERMISSIONS = ['work_orders.close'];
const CLOSED: readonly WorkOrderStatus[] = ['closed', 'cancelled'];
/** Jobs still to do are never cut short; of the finished ones, the most recent are listed and all of them are counted. */
const ACTIVE_STATUSES: readonly WorkOrderStatus[] = ['assigned', 'accepted', 'travelling', 'on_site', 'paused'];
const FINISHED_STATUSES: readonly WorkOrderStatus[] = ['completed', 'verified', 'closed'];
const FINISHED_LISTED = 50;

/** The company the signed-in contractor works for. Anyone who isn't tied to a company is refused. */
async function myCompany(tx: Tx, auth: AuthContext) {
  const { tenantId, id } = auth.membership!;
  const link = await tx.contractorUser.findFirst({
    where: { tenantId, membershipId: id },
    include: { contractor: true },
  });
  if (!link) {
    throw new ForbiddenException({
      code: 'not_a_contractor',
      message: 'Your account isn’t linked to a contractor company.',
    });
  }
  return link.contractor;
}

/** A job that is with the contractor's company. A job anywhere else, or another company's, doesn't exist for them. */
async function myJob(tx: Tx, auth: AuthContext, contractorId: string, id: string) {
  const job = await tx.workOrder.findFirst({
    where: { tenantId: auth.membership!.tenantId, id, contractorId },
    include: { location: { select: { name: true, restrictedAccess: true } } },
  });
  if (!job) throw new NotFoundException({ code: 'work_order_not_found', message: 'Work order not found.' });
  return job;
}

type JobRow = Awaited<ReturnType<typeof myJob>>;

/** The site a job's location is at: the location itself if it is a site, or the site it is in. */
type SiteInfo = { name: string; restrictedAccess: string | null };

async function sitesFor(tx: Tx, tenantId: string, rows: JobRow[]): Promise<Map<string, SiteInfo>> {
  const ids = [...new Set(rows.map((job) => job.locationId))];
  if (!ids.length) return new Map();
  const paths = await tx.locationPath.findMany({
    where: { tenantId, descendantId: { in: ids }, ancestor: { kind: 'site' } },
    select: { descendantId: true, ancestor: { select: { name: true, restrictedAccess: true } } },
    orderBy: [{ descendantId: 'asc' }, { ancestorId: 'asc' }],
  });
  const sites = new Map<string, SiteInfo>();
  for (const path of paths) if (!sites.has(path.descendantId)) sites.set(path.descendantId, path.ancestor);
  return sites;
}

function portalJob(job: JobRow, site: SiteInfo | undefined): PortalJob | null {
  const status = job.status as WorkOrderStatus;
  const tab = portalJobTab(status);
  if (!tab) return null;
  // A job in a room, floor or building is at a site, so the contractor is told which, and where in it. Access notes are
  // kept on either, so both are shown.
  const siteName = site?.name ?? job.location.name;
  const access = [site?.restrictedAccess, job.location.restrictedAccess].filter(
    (note, index, all): note is string => !!note && all.indexOf(note) === index,
  );
  return {
    id: job.id,
    number: job.number,
    title: job.title,
    status,
    pauseReason: job.pauseReason as WorkOrderPauseReason | null,
    tab,
    priority: job.priority,
    site: siteName,
    place: job.location.name === siteName ? null : job.location.name,
    access: access.length ? access.join(' ') : null,
    nteMinor: job.nteMinor,
    currency: job.currency,
    respondBy: job.responseDueAt?.toISOString() ?? null,
    fixBy: job.fixDueAt?.toISOString() ?? null,
    nextStatuses: workOrderNextStatuses(status, PORTAL_PERMISSIONS).filter((next) =>
      WORK_ORDER_FIELD_STATUSES.includes(next),
    ),
    canRespond: status === 'assigned',
  };
}

/**
 * The contractor portal: a contractor company's people sign in with an account and see the jobs that are with
 * their company, accept or decline them and move them on. It is the same work as the emailed link, for people
 * who work for the organisation regularly.
 */
@Controller('contractor-portal')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('contractors')
export class ContractorPortalController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('work_orders.read')
  overview(@Req() req: Request): Promise<PortalOverview> {
    const auth = req.auth!;
    // The portal shows work orders, so a tenant that has them switched off gets none, as on the staff screens.
    assertAccess(auth.access, 'work_orders');
    return withTenant(this.db, auth.membership!.tenantId, async (tx) => {
      const { tenantId } = auth.membership!;
      const company = await myCompany(tx, auth);
      const include = { location: { select: { name: true, restrictedAccess: true } } };
      const mine = { tenantId, contractorId: company.id };
      const active = await tx.workOrder.findMany({
        where: { ...mine, status: { in: [...ACTIVE_STATUSES] } },
        include,
        orderBy: [{ priority: 'asc' }, { fixDueAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
      });
      const finished = await tx.workOrder.findMany({
        where: { ...mine, status: { in: [...FINISHED_STATUSES] } },
        include,
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        take: FINISHED_LISTED,
      });
      const finishedCount = await tx.workOrder.count({ where: { ...mine, status: { in: [...FINISHED_STATUSES] } } });
      const listed = [...active, ...finished];
      const sites = await sitesFor(tx, tenantId, listed);
      const jobs = listed
        .map((job) => portalJob(job, sites.get(job.locationId)))
        .filter((job): job is PortalJob => job !== null);
      const counts = Object.fromEntries(PORTAL_JOB_TABS.map((tab) => [tab, 0])) as PortalOverview['counts'];
      for (const job of jobs) counts[job.tab] += 1;
      counts.completed = finishedCount;
      counts.inProgress = jobs.filter((job) => job.status === 'travelling' || job.status === 'on_site').length;
      const today = localDate(new Date(), PPM_TIME_ZONE);
      const documents = await tx.contractorDocument.findMany({
        where: { tenantId, contractorId: company.id },
        orderBy: [{ expiresOn: 'asc' }, { id: 'asc' }],
      });
      // The newest document of each kind is the one that counts, so a renewal hides the old certificate.
      const latest = new Map<string, (typeof documents)[number]>();
      for (const document of documents) {
        const key = document.typeKey === 'other' ? 'other:' + document.label : document.typeKey;
        const held = latest.get(key);
        if (!held || (document.expiresOn?.getTime() ?? Infinity) > (held.expiresOn?.getTime() ?? Infinity)) {
          latest.set(key, document);
        }
      }
      const notices = [...latest.values()].flatMap((document) => {
        const expiresOn = document.expiresOn?.toISOString().slice(0, 10) ?? null;
        const status = documentStatus(expiresOn, today);
        return status === 'current' ? [] : [{ id: document.id, label: document.label, expiresOn, status }];
      });
      return {
        company: { id: company.id, number: company.number, name: company.name, status: company.status },
        organisation: auth.membership!.tenant.name,
        counts,
        jobs,
        notices,
      };
    });
  }

  /** Takes a job on. Only a job that has been sent to the company and not yet answered can be accepted. */
  @Post('jobs/:id/accept')
  @RequirePermission('work_orders.close')
  accept(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.move(req, id, { status: 'accepted' }, true);
  }

  @Post('jobs/:id/status')
  @RequirePermission('work_orders.close')
  status(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.move(req, id, parse(contractorStatusSchema, body), false);
  }

  /** Hands a job that nobody has started back to the organisation, with a reason, so it can go to someone else. */
  @Post('jobs/:id/decline')
  @RequirePermission('work_orders.close')
  decline(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(declineJobSchema, body);
    return withWorkOrderWrite(this.db, req.auth!, 'work_orders.close', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      const company = await myCompany(tx, auth);
      const job = await myJob(tx, auth, company.id, id);
      const current = job.status as WorkOrderStatus;
      if (!WORK_ORDER_UNASSIGNABLE.includes(current)) {
        throw new UnprocessableEntityException('This job has been started, so it can’t be declined. Ask the team.');
      }
      const now = new Date();
      await tx.workOrderContractor.updateMany({
        where: { tenantId, workOrderId: id, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.workOrder.update({
        where: { id },
        data: { status: 'logged', contractorId: null, version: { increment: 1 } },
      });
      await tx.workOrderEntry.create({
        data: {
          tenantId,
          workOrderId: id,
          authorId: memberId,
          kind: 'assignment',
          body: `${company.name} declined: ${input.reason}`,
        },
      });
      await notifyDeclined(tx, tenantId, job, company.name, input.reason);
      await audit(
        tx,
        auth,
        {
          action: 'work_order.contractor_decline',
          entityType: 'work_order',
          entityId: id,
          changes: { contractorId: company.id, contractor: company.name, reason: input.reason, via: 'portal' },
        },
        req.ip,
      );
      return { id, declined: true };
    });
  }

  private move(
    req: Request,
    id: string,
    input: { status: WorkOrderStatus; pauseReason?: WorkOrderPauseReason; note?: string },
    onlyNew: boolean,
  ) {
    return withWorkOrderWrite(this.db, req.auth!, 'work_orders.close', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      const company = await myCompany(tx, auth);
      const job = await myJob(tx, auth, company.id, id);
      const current = job.status as WorkOrderStatus;
      if (CLOSED.includes(current) || (onlyNew && current !== 'assigned')) {
        throw new UnprocessableEntityException('That status change is unavailable.');
      }
      if (!workOrderNextStatuses(current, PORTAL_PERMISSIONS).includes(input.status)) {
        throw new UnprocessableEntityException('That status change is unavailable.');
      }
      await assertChecklistsAllow(tx, tenantId, id, current, input.status);
      const now = new Date();
      const { reopened, data, clockNote } = await statusChange(tx, job, current, input.status, input.pauseReason, now);
      const next = await tx.workOrder.update({
        where: { id },
        data: { ...data, version: { increment: 1 } },
        include: { location: { select: { name: true, restrictedAccess: true } } },
      });
      await tx.workOrderEntry.create({
        data: {
          tenantId,
          workOrderId: id,
          authorId: memberId,
          kind: 'status',
          body: statusEntryBody(input.status, input.pauseReason, input.note, clockNote),
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'work_order.status',
          entityType: 'work_order',
          entityId: id,
          changes: {
            before: { status: current },
            after: { status: input.status },
            sla: clockNote,
            via: 'contractor_portal',
            contractor: company.name,
          },
        },
        req.ip,
      );
      if (next.ppmScheduleAssetId && input.status === 'completed') {
        await recordPpmDone(tx, tenantId, next.ppmScheduleAssetId, localDate(now, PPM_TIME_ZONE));
      }
      if (next.requestId && (input.status === 'completed' || reopened)) {
        await syncRequest(tx, tenantId, next.requestId, null);
      }
      return portalJob(next, (await sitesFor(tx, tenantId, [next])).get(next.locationId));
    });
  }
}

/** Tells the people who can assign work that a contractor turned a job down, once for each person and job. */
async function notifyDeclined(
  tx: Tx,
  tenantId: string,
  job: { id: string; number: string; title: string; version: number },
  contractor: string,
  reason: string,
) {
  const roles = await tx.role.findMany({
    where: { tenantId, permissions: { has: 'work_orders.assign' } },
    select: { key: true },
  });
  const people = await tx.membership.findMany({
    where: { tenantId, status: 'active', role: { in: roles.map(({ key }) => key) } },
    select: { id: true, account: { select: { email: true } } },
  });
  if (!people.length) return;
  const created = await tx.notification.createManyAndReturn({
    data: people.map((person) => ({
      tenantId,
      recipientId: person.id,
      recipientEmail: person.account.email,
      workOrderId: job.id,
      eventKey: `work_order.declined:${job.id}:${job.version}:${person.id}`,
      title: `${contractor} declined ${job.number}`,
      body: `${job.title}: ${reason}. The job is back in the queue.`,
    })),
    skipDuplicates: true,
    select: { id: true },
  });
  if (created.length) {
    await tx.outboxMessage.createMany({
      data: created.map(({ id }) => ({ tenantId, topic: 'notification.deliver', payload: { notificationId: id } })),
    });
  }
}
