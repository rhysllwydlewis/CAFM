import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { randomBytes } from 'node:crypto';
import { withAccount, withTenant } from '@fmstead/db';
import { eraseSubjectSchema, type SubjectErasureResult } from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';

/** Most rows of each kind in one export. A larger export is flagged so nothing is silently left out. */
const EXPORT_LIMIT = 5000;
const ERASED_NAME = 'Erased person';

/**
 * Subject access requests (UK GDPR): export everything this organisation holds about a person, and erase it with
 * anonymisation where records must stay. The organisation is the controller; these are the tools for its Super Users.
 */
@Controller('admin/retention/subjects')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class SubjectAccessController {
  constructor(private readonly db: PrismaService) {}

  @Get(':membershipId/export')
  @RequirePermission('retention.manage')
  async export(@Req() req: Request, @Param('membershipId', ParseUUIDPipe) membershipId: string) {
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const member = await tx.membership.findFirst({
        where: { id: membershipId, tenantId },
        include: { account: { select: { name: true, email: true, username: true, createdAt: true } } },
      });
      if (!member) throw new NotFoundException('That person was not found.');
      const take = EXPORT_LIMIT + 1;
      const email = member.account.email;
      const byEmail = email ? { equals: email, mode: 'insensitive' as const } : undefined;
      const [
        requests,
        workOrders,
        createdWorkOrders,
        requestEntries,
        workOrderEntries,
        notifications,
        visits,
        times,
        audits,
      ] = await Promise.all([
        tx.serviceRequest.findMany({
          where: {
            tenantId,
            OR: [
              { requesterId: membershipId },
              { assigneeId: membershipId },
              ...(byEmail ? [{ externalEmail: byEmail }] : []),
            ],
          },
          select: {
            number: true,
            title: true,
            description: true,
            answers: true,
            feedback: true,
            status: true,
            channel: true,
            requesterId: true,
            assigneeId: true,
            externalEmail: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'asc' },
          take,
        }),
        tx.workOrder.findMany({
          where: { tenantId, assigneeId: membershipId },
          select: { number: true, title: true, status: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
          take,
        }),
        tx.workOrder.findMany({
          where: { tenantId, createdById: membershipId },
          select: { number: true, title: true, status: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
          take,
        }),
        tx.requestEntry.findMany({
          where: { tenantId, authorId: membershipId },
          select: { body: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
          take,
        }),
        tx.workOrderEntry.findMany({
          where: { tenantId, authorId: membershipId },
          select: { body: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
          take,
        }),
        tx.notification.findMany({
          where: {
            tenantId,
            OR: [{ recipientId: membershipId }, ...(byEmail ? [{ recipientEmail: byEmail }] : [])],
          },
          select: { body: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
          take,
        }),
        tx.siteVisit.findMany({
          where: { tenantId, membershipId },
          select: { signedInAt: true, signedOutAt: true },
          orderBy: { signedInAt: 'asc' },
          take,
        }),
        tx.workOrderTime.findMany({
          where: { tenantId, memberId: membershipId },
          select: { minutes: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
          take,
        }),
        tx.auditEvent.findMany({
          where: { tenantId, actorMembershipId: membershipId },
          select: { action: true, entityType: true, entityId: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
          take,
        }),
      ]);
      const section = <T>(rows: T[]) => ({ rows: rows.slice(0, EXPORT_LIMIT), truncated: rows.length > EXPORT_LIMIT });
      await audit(
        tx,
        auth,
        { action: 'retention.subject_exported', entityType: 'membership', entityId: membershipId },
        req.ip,
      );
      return {
        generatedAt: new Date().toISOString(),
        profile: {
          name: member.account.name,
          email: member.account.email,
          username: member.account.username,
          role: member.role,
          title: member.title,
          status: member.status,
          memberSince: member.createdAt.toISOString(),
        },
        requests: section(requests),
        workOrdersAssigned: section(workOrders),
        workOrdersCreated: section(createdWorkOrders),
        requestNotes: section(requestEntries),
        workOrderNotes: section(workOrderEntries),
        notifications: section(notifications),
        siteVisits: section(visits),
        timeRecorded: section(times),
        activity: section(audits),
      };
    });
  }

  @Post(':membershipId/erase')
  @RequirePermission('retention.manage')
  async erase(
    @Req() req: Request,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @Body() body: unknown,
  ): Promise<SubjectErasureResult> {
    const { reason } = parse(eraseSubjectSchema, body);
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    if (membershipId === auth.membership!.id) throw new ForbiddenException({ code: 'cannot_change_self' });
    const result = await withTenant(this.db, tenantId, async (tx) => {
      const member = await tx.membership.findFirst({
        where: { id: membershipId, tenantId },
        include: { account: { select: { id: true, email: true, isDemo: true } } },
      });
      if (!member) throw new NotFoundException('That person was not found.');
      if (member.account.isDemo) throw new ForbiddenException({ code: 'demo_locked' });
      if (member.status === 'active') {
        throw new ConflictException('Deactivate this person first, then erase their data.');
      }
      const email = member.account.email;
      const counts: Record<string, number> = {};
      const byEmail = email ? { equals: email, mode: 'insensitive' as const } : undefined;
      // Notifications go by membership and, for people who only ever wrote in, by the address they used.
      counts.notifications = (
        await tx.notification.deleteMany({
          where: {
            tenantId,
            OR: [{ recipientId: membershipId }, ...(byEmail ? [{ recipientEmail: byEmail }] : [])],
          },
        })
      ).count;
      counts.pushSubscriptions = (await tx.pushSubscription.deleteMany({ where: { tenantId, membershipId } })).count;
      counts.savedViews = (await tx.savedView.deleteMany({ where: { tenantId, ownerId: membershipId } })).count;
      // Names written beside notes stay with the note but no longer say who wrote it.
      counts.noteNames = (
        await tx.workOrderEntry.updateMany({
          where: { tenantId, authorId: membershipId, actorName: { not: null } },
          data: { actorName: ERASED_NAME },
        })
      ).count;
      if (byEmail) {
        counts.mailLogEntries = (
          await tx.receivedRequestMessage.deleteMany({ where: { tenantId, sender: byEmail } })
        ).count;
        counts.requestEmails = (
          await tx.serviceRequest.updateMany({
            where: { tenantId, externalEmail: { equals: email, mode: 'insensitive' } },
            data: { externalEmail: null },
          })
        ).count;
      }
      await tx.membership.update({ where: { id: membershipId }, data: { title: null } });
      // Row security hides other organisations here, so the person's other memberships are counted by account.
      const others = await withAccount(this.db, member.accountId, (a) =>
        a.membership.count({ where: { accountId: member.accountId, id: { not: membershipId } } }),
      );
      if (others === 0) {
        // The sign-in account belongs to this organisation alone, so it is made anonymous and can no longer sign in.
        // It is in the same transaction as the audit event, so a failure leaves neither half done.
        const accountId = member.accountId;
        await tx.session.deleteMany({ where: { accountId } });
        await tx.mobileDevice.deleteMany({ where: { accountId } });
        await tx.accountMfa.deleteMany({ where: { accountId } });
        await tx.mfaRecoveryCode.deleteMany({ where: { accountId } });
        await tx.account.update({
          where: { id: accountId },
          data: {
            name: ERASED_NAME,
            email: null,
            username: null,
            passwordHash: `erased:${randomBytes(16).toString('hex')}`,
            preferences: {},
          },
        });
      }
      await audit(
        tx,
        auth,
        {
          action: 'retention.subject_erased',
          entityType: 'membership',
          entityId: membershipId,
          changes: { reason, accountAnonymised: others === 0, counts },
        },
        req.ip,
      );
      return { accountAnonymised: others === 0, counts };
    });
    return { membershipId, accountAnonymised: result.accountAnonymised, counts: result.counts };
  }
}
