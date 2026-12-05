import {
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  daysBetween,
  listDocumentRequestsSchema,
  localDate,
  UK_TIME_ZONE,
  type DocumentRequestRow,
} from '@fmstead/shared';
import { withTenant, type Prisma } from '@fmstead/db';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { queueTenantEmail } from '../../core/mail';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { withContractorWrite } from './contractor-scope';

const today = () => localDate(new Date(), UK_TIME_ZONE);
const DAY_MS = 24 * 60 * 60 * 1000;

/** Every request for a document across the contractors, so overdue ones can be chased from one place. */
@Controller('document-requests')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('contractors')
export class DocumentRequestsController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('contractors.read')
  list(@Req() req: Request, @Query() query: unknown) {
    const input = parse(listDocumentRequestsSchema, query);
    const { tenantId } = req.auth!.membership!;
    const day = today();
    const dueDay = new Date(`${day}T00:00:00Z`);
    const where: Record<'overdue' | 'open' | 'answered', Prisma.ContractorDocumentRequestWhereInput> = {
      overdue: { tenantId, fulfilledAt: null, dueOn: { lt: dueDay } },
      open: { tenantId, fulfilledAt: null, OR: [{ dueOn: null }, { dueOn: { gte: dueDay } }] },
      answered: { tenantId, fulfilledAt: { not: null } },
    };
    const order = {
      overdue: [{ dueOn: 'asc' }, { id: 'asc' }],
      open: [{ dueOn: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
      answered: [{ fulfilledAt: 'desc' }, { id: 'asc' }],
    } as const;
    const states = input.state ? [input.state] : (['overdue', 'open', 'answered'] as const);
    return withTenant(this.db, tenantId, async (tx) => {
      // Each state is filtered and ordered in the database before its cap, so a request is never pushed out of view
      // by newer ones, and the counts cover everything.
      const [overdue, open, answered] = await Promise.all([
        tx.contractorDocumentRequest.count({ where: where.overdue }),
        tx.contractorDocumentRequest.count({ where: where.open }),
        tx.contractorDocumentRequest.count({ where: where.answered }),
      ]);
      const items: DocumentRequestRow[] = [];
      for (const state of states) {
        const rows = await tx.contractorDocumentRequest.findMany({
          where: where[state],
          orderBy: [...order[state]],
          include: { contractor: { select: { name: true, number: true } } },
          take: 200,
        });
        for (const row of rows) {
          const dueOn = row.dueOn ? row.dueOn.toISOString().slice(0, 10) : null;
          items.push({
            id: row.id,
            typeKey: row.typeKey,
            label: row.label,
            note: row.note,
            dueOn,
            requestedAt: row.requestedAt.toISOString(),
            fulfilledAt: row.fulfilledAt?.toISOString() ?? null,
            contractorId: row.contractorId,
            contractorName: row.contractor.name,
            contractorNumber: row.contractor.number,
            state,
            daysOverdue: state === 'overdue' && dueOn ? daysBetween(dueOn, day) : null,
            lastRemindedAt: row.lastRemindedAt?.toISOString() ?? null,
          });
        }
      }
      return { items, counts: { open, overdue, answered } };
    });
  }

  /** Chases an open request: emails the contractor again. Once a day at most, because it is easy to press twice. */
  @Post(':requestId/remind')
  @RequirePermission('contractors.manage')
  remind(@Req() req: Request, @Param('requestId', ParseUUIDPipe) requestId: string) {
    return withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const request = await tx.contractorDocumentRequest.findFirst({
        where: { tenantId, id: requestId },
        include: { contractor: { select: { id: true, name: true, contactEmail: true } } },
      });
      if (!request) throw new NotFoundException({ code: 'request_not_found', message: 'Request not found.' });
      if (request.fulfilledAt) {
        throw new ConflictException({ code: 'request_answered', message: 'That request has already been answered.' });
      }
      const { contractor } = request;
      if (!contractor.contactEmail) {
        throw new UnprocessableEntityException(`${contractor.name} has no contact email to send the reminder to.`);
      }
      const now = new Date();
      if (request.lastRemindedAt && now.getTime() - request.lastRemindedAt.getTime() < DAY_MS) {
        throw new ConflictException({
          code: 'request_recently_chased',
          message: 'This request was chased in the last 24 hours.',
        });
      }
      const label = request.label.toLowerCase();
      const dueOn = request.dueOn ? request.dueOn.toISOString().slice(0, 10) : null;
      // Claim the chase atomically, so two presses at once send one email, not two.
      const claimed = await tx.contractorDocumentRequest.updateMany({
        where: {
          tenantId,
          id: request.id,
          fulfilledAt: null,
          OR: [{ lastRemindedAt: null }, { lastRemindedAt: { lt: new Date(now.getTime() - DAY_MS) } }],
        },
        data: { lastRemindedAt: now },
      });
      if (claimed.count === 0) {
        throw new ConflictException({
          code: 'request_recently_chased',
          message: 'This request was chased in the last 24 hours.',
        });
      }
      await queueTenantEmail(tx, tenantId, {
        to: contractor.contactEmail,
        subject: `Reminder: ${auth.membership!.tenant.name} still needs your ${label}`,
        text: [
          `${auth.membership!.tenant.name} is still waiting for a copy of ${contractor.name}'s ${label}.`,
          dueOn ? `It was due by ${dueOn}.` : 'Please send it as soon as you can.',
          '\nYou can add it from the contractor portal, or send it to your usual contact there.',
        ].join('\n'),
        capture: auth.membership!.tenant.demo,
      });
      await audit(
        tx,
        auth,
        {
          action: 'contractor.document_request_remind',
          entityType: 'contractor',
          entityId: contractor.id,
          changes: { requestId },
        },
        req.ip,
      );
      return { id: request.id, lastRemindedAt: now.toISOString() };
    });
  }
}
