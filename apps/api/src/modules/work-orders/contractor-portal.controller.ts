import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UploadedFile,
  UnprocessableEntityException,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { PPM_TIME_ZONE, recordPpmDone, withTenant, type Tx } from '@fmstead/db';
import {
  CONTRACTOR_DOCUMENT_TYPES,
  contractorDocumentSchema,
  contractorStatusSchema,
  declineJobSchema,
  uploadPhotoQuerySchema,
  documentStatus,
  localDate,
  portalJobTab,
  PORTAL_JOB_TABS,
  WORK_ORDER_UNASSIGNABLE,
  type PortalJob,
  type ContractorDocumentType,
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
import { type Upload, uploadOptions } from '../attachments/attachment-file';
import { AttachmentsService } from '../attachments/attachments.service';
import { parse } from '../../core/validation';
import type { AuthContext } from '../../core/session';
import { scorecards } from '../contractors/contractor-scorecard';
import { syncRequest } from './request-sync';
import { assertChecklistsAllow } from './work-order-checklists';
import { statusChange, statusEntryBody } from './work-order-records';
import {
  addedStatusKeys,
  behaviourOf,
  fieldMoves,
  initialWorkOrderState,
  loadWorkOrderWorkflow,
  workOrderStatusLabel,
  type WorkOrderWorkflow,
} from './work-order-workflow';
import { readPhotos } from './work-order-evidence.controller';
import { withWorkOrderWrite } from './work-order-scope';

/** What a contractor's own account may do to a job: the steps of doing it. */
const PORTAL_PERMISSIONS_SET: ReadonlySet<string> = new Set(['work_orders.close']);
const CLOSED: readonly WorkOrderStatus[] = ['closed', 'cancelled'];
/** Jobs still to do are never cut short; of the finished ones, the most recent are listed and all of them are counted. */
const ACTIVE_STATUSES: readonly WorkOrderStatus[] = ['assigned', 'accepted', 'travelling', 'on_site', 'paused'];
const FINISHED_STATUSES: readonly WorkOrderStatus[] = ['completed', 'verified', 'closed'];
const FINISHED_LISTED = 50;
/** How many certificates a company may have waiting for staff at once, and in all. */
const PENDING_DOCUMENT_LIMIT = 20;
const DOCUMENT_LIMIT = 100;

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

function portalJob(job: JobRow, site: SiteInfo | undefined, workflow: WorkOrderWorkflow | null): PortalJob | null {
  const status = job.status;
  // A state the organisation added sits on the tab of the built-in status its category matches.
  const behaves = behaviourOf(workflow, status);
  const tab = portalJobTab(behaves);
  const moves = fieldMoves(workflow, status, PORTAL_PERMISSIONS_SET);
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
    statusLabel: workOrderStatusLabel(workflow, status),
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
    nextStatuses: moves.map((m) => m.status),
    moves: moves.map((m) => ({ status: m.status, label: m.label, requireReason: m.requireReason })),
    // Answering is accepting, so a workflow with no move from assigned to accepted leaves nothing to answer with.
    canRespond: status === 'assigned' && moves.some((m) => m.status === 'accepted'),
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
  constructor(
    private readonly db: PrismaService,
    private readonly files: AttachmentsService,
  ) {}

  /** The company's own scorecard for the last twelve months. Only the company's own jobs are counted. */
  @Get('performance')
  @RequirePermission('work_orders.read')
  performance(@Req() req: Request) {
    const auth = req.auth!;
    assertAccess(auth.access, 'work_orders');
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const company = await myCompany(tx, auth);
      return (await scorecards(tx, tenantId, [company.id], {})).get(company.id)!;
    });
  }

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
      const flow = await loadWorkOrderWorkflow(tx, tenantId);
      // States the organisation added are listed with the built-in ones their category matches.
      const activeKeys = [...ACTIVE_STATUSES, ...addedStatusKeys(flow, ['active', 'paused'])];
      const finishedKeys = [...FINISHED_STATUSES, ...addedStatusKeys(flow, ['done'])];
      const active = await tx.workOrder.findMany({
        where: { ...mine, status: { in: activeKeys } },
        include,
        orderBy: [{ priority: 'asc' }, { fixDueAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
      });
      const finished = await tx.workOrder.findMany({
        where: { ...mine, status: { in: finishedKeys } },
        include,
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        take: FINISHED_LISTED,
      });
      const finishedCount = await tx.workOrder.count({ where: { ...mine, status: { in: finishedKeys } } });
      const listed = [...active, ...finished];
      const sites = await sitesFor(tx, tenantId, listed);
      const jobs = listed
        .map((job) => portalJob(job, sites.get(job.locationId), flow))
        .filter((job): job is PortalJob => job !== null);
      const counts = Object.fromEntries(PORTAL_JOB_TABS.map((tab) => [tab, 0])) as PortalOverview['counts'];
      for (const job of jobs) counts[job.tab] += 1;
      counts.completed = finishedCount;
      counts.inProgress = jobs.filter((job) =>
        ['travelling', 'on_site'].includes(behaviourOf(flow, job.status)),
      ).length;
      const today = localDate(new Date(), PPM_TIME_ZONE);
      const everything = await tx.contractorDocument.findMany({
        where: { tenantId, contractorId: company.id },
        orderBy: [{ expiresOn: 'asc' }, { id: 'asc' }],
      });
      // A certificate sent from here counts once staff accept it, so until then it is listed apart.
      const documents = everything.filter((document) => !document.pendingCheck);
      const waiting = everything.filter((document) => document.pendingCheck);
      const scans = waiting.length
        ? await tx.recordAttachment.groupBy({
            by: ['contractorDocumentId'],
            where: { tenantId, contractorDocumentId: { in: waiting.map(({ id }) => id) } },
            _count: { _all: true },
          })
        : [];
      const scanCount = new Map(scans.map((entry) => [entry.contractorDocumentId, entry._count._all]));
      const asked = await tx.contractorDocumentRequest.findMany({
        where: { tenantId, contractorId: company.id, fulfilledAt: null },
        orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
        take: 20,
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
        submitted: waiting.map((document) => ({
          id: document.id,
          label: document.label,
          expiresOn: document.expiresOn?.toISOString().slice(0, 10) ?? null,
          fileCount: scanCount.get(document.id) ?? 0,
          submittedAt: document.createdAt.toISOString(),
        })),
        requests: asked.map((request) => ({
          id: request.id,
          typeKey: request.typeKey,
          label: request.label,
          note: request.note,
          dueOn: request.dueOn?.toISOString().slice(0, 10) ?? null,
        })),
      };
    });
  }

  /**
   * Sends staff a certificate to check: its details first, then the scan with `PUT documents/:id/attachments`. It
   * counts towards what the company must hold only once staff accept it, so a typed date can't lift a suspension.
   */
  @Post('documents')
  @RequirePermission('work_orders.close')
  addDocument(@Req() req: Request, @Body() body: unknown) {
    const input = parse(contractorDocumentSchema, body);
    return withWorkOrderWrite(this.db, req.auth!, 'work_orders.close', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      const company = await myCompany(tx, auth);
      if (company.status === 'inactive') {
        throw new UnprocessableEntityException('Your company is inactive, so it can’t send documents.');
      }
      const held = await tx.contractorDocument.groupBy({
        by: ['pendingCheck'],
        where: { tenantId, contractorId: company.id },
        _count: { _all: true },
      });
      const waiting = held.find((entry) => entry.pendingCheck)?._count._all ?? 0;
      if (waiting >= PENDING_DOCUMENT_LIMIT) {
        throw new UnprocessableEntityException(
          'You have several documents waiting to be checked. Wait for them first.',
        );
      }
      if (held.reduce((sum, entry) => sum + entry._count._all, 0) >= DOCUMENT_LIMIT) {
        throw new UnprocessableEntityException('A contractor can have up to 100 documents.');
      }
      const label =
        input.typeKey === 'other'
          ? (input.label ?? 'Document')
          : CONTRACTOR_DOCUMENT_TYPES[input.typeKey as ContractorDocumentType].label;
      const day = (value: string | null | undefined) => (value ? new Date(`${value}T00:00:00Z`) : null);
      const row = await tx.contractorDocument.create({
        data: {
          tenantId,
          contractorId: company.id,
          typeKey: input.typeKey,
          label,
          reference: input.reference,
          // The cover is for staff to record when they accept it, so a contractor's own figure is ignored.
          coverMinor: null,
          issuedOn: day(input.issuedOn),
          expiresOn: day(input.expiresOn),
          notes: input.notes,
          pendingCheck: true,
          createdById: memberId,
        },
        select: { id: true, label: true },
      });
      await notifyDocument(tx, tenantId, company, row);
      await audit(
        tx,
        auth,
        {
          action: 'contractor.document_submit',
          entityType: 'contractor',
          entityId: company.id,
          changes: { documentId: row.id, type: input.typeKey, expiresOn: input.expiresOn ?? null, via: 'portal' },
        },
        req.ip,
      );
      return { id: row.id, label: row.label };
    });
  }

  /** The scan of a certificate the company has sent and staff have not accepted yet. */
  @Put('documents/:documentId/attachments')
  @RequirePermission('work_orders.close')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  upload(@Req() req: Request, @Param('documentId', ParseUUIDPipe) id: string, @UploadedFile() file?: Upload) {
    return this.files.upload(req, { type: 'portalDocument', id }, file);
  }

  /** The photos on one of the company's jobs. A job that isn't with the company doesn't exist for them. */
  @Get('jobs/:id/photos')
  @RequirePermission('work_orders.read')
  photos(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const auth = req.auth!;
    assertAccess(auth.access, 'work_orders');
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const company = await myCompany(tx, auth);
      await myJob(tx, auth, company.id, id);
      return readPhotos(tx, tenantId, id);
    });
  }

  /** `?phase=before|after|other&caption=…` with the photo as the `file` part. */
  @Put('jobs/:id/photos')
  @RequirePermission('work_orders.close')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  async addPhoto(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Upload) {
    const { phase, caption } = parse(uploadPhotoQuerySchema, req.query);
    const saved = await this.files.upload(req, { type: 'portalJob', id }, file, { phase, caption });
    return { ...saved, phase, caption: caption ?? null };
  }

  @Get('jobs/:id/photos/:fileId')
  @RequirePermission('work_orders.read')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "default-src 'none'; sandbox")
  photo(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Param('fileId', ParseUUIDPipe) fileId: string) {
    assertAccess(req.auth!.access, 'work_orders');
    return this.files.download(req, { type: 'portalJob', id }, fileId);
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
      const flow = await loadWorkOrderWorkflow(tx, tenantId);
      if (!WORK_ORDER_UNASSIGNABLE.includes(behaviourOf(flow, job.status))) {
        throw new UnprocessableEntityException('This job has been started, so it can’t be declined. Ask the team.');
      }
      const now = new Date();
      await tx.workOrderContractor.updateMany({
        where: { tenantId, workOrderId: id, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.workOrder.update({
        where: { id },
        data: {
          // Back to the queue: the state a new job starts in under the saved workflow, or logged without one.
          status: (flow && (await initialWorkOrderState(tx, tenantId))) || 'logged',
          contractorId: null,
          version: { increment: 1 },
        },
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
    input: { status: string; pauseReason?: WorkOrderPauseReason; note?: string },
    onlyNew: boolean,
  ) {
    return withWorkOrderWrite(this.db, req.auth!, 'work_orders.close', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      const company = await myCompany(tx, auth);
      const job = await myJob(tx, auth, company.id, id);
      const current = job.status;
      const flow = await loadWorkOrderWorkflow(tx, tenantId);
      const from = behaviourOf(flow, current);
      if (CLOSED.includes(from) || (onlyNew && current !== 'assigned')) {
        throw new UnprocessableEntityException('That status change is unavailable.');
      }
      const move = fieldMoves(flow, current, PORTAL_PERMISSIONS_SET).find((m) => m.status === input.status);
      if (!move) throw new UnprocessableEntityException('That status change is unavailable.');
      if (move.requireReason && !input.note) {
        throw new UnprocessableEntityException({ code: 'reason_required', message: 'Add a note saying why.' });
      }
      // A state the organisation added behaves as the built-in status its category matches, as for staff.
      const to = input.status;
      const effective = behaviourOf(flow, to);
      await assertChecklistsAllow(tx, tenantId, id, from, effective);
      const now = new Date();
      const { reopened, data, clockNote } = await statusChange(tx, job, from, effective, input.pauseReason, now);
      const next = await tx.workOrder.update({
        where: { id },
        data: { ...data, status: to, version: { increment: 1 } },
        include: { location: { select: { name: true, restrictedAccess: true } } },
      });
      await tx.workOrderEntry.create({
        data: {
          tenantId,
          workOrderId: id,
          authorId: memberId,
          kind: 'status',
          body: statusEntryBody(workOrderStatusLabel(flow, to), input.pauseReason, input.note, clockNote),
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
            after: { status: to },
            sla: clockNote,
            via: 'contractor_portal',
            contractor: company.name,
          },
        },
        req.ip,
      );
      if (next.ppmScheduleAssetId && effective === 'completed') {
        await recordPpmDone(tx, tenantId, next.ppmScheduleAssetId, localDate(now, PPM_TIME_ZONE));
      }
      if (next.requestId && (effective === 'completed' || reopened)) {
        await syncRequest(tx, tenantId, next.requestId, null);
      }
      return portalJob(next, (await sitesFor(tx, tenantId, [next])).get(next.locationId), flow);
    });
  }
}

/** Tells the people who manage contractors that a company sent a certificate to check. */
async function notifyDocument(
  tx: Tx,
  tenantId: string,
  company: { id: string; name: string },
  document: { id: string; label: string },
) {
  const roles = await tx.role.findMany({
    where: { tenantId, permissions: { has: 'contractors.manage' } },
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
      eventKey: `contractor.document_submitted:${document.id}:${person.id}`,
      title: `${company.name} sent a ${document.label.toLowerCase()}`,
      body: `Check it and accept it on their contractor page. Until then it doesn’t count.`,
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
