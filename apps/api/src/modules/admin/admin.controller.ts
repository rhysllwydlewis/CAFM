import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { scopedLocations, withTenant } from '@fmstead/db';
import {
  ADMIN_CALENDARS_PAGE_SIZE,
  adminCalendarsQuerySchema,
  adminUsersQuerySchema,
  shortUsername,
  siteCalendarSchema,
  type AdminCalendars,
  type AdminOverview,
  type AdminUser,
  type AdminUsersPage,
  type MemberSiteAccess,
  type SiteAccessOverview,
} from '@fmstead/shared';
import { administrableMembers, isDelegated } from '../../core/delegation';
import { PermissionGuard, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { visibleMembers } from '../../core/data-scope';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Read models for the Super User admin console (P1-09). Changes go through the existing people, roles and settings endpoints. */
@Controller('admin')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class AdminController {
  constructor(private readonly db: PrismaService) {}

  /** Headline numbers and the setup checklist for the admin overview. */
  @Get('overview')
  @RequirePermission('settings.manage')
  async overview(@Req() req: Request): Promise<AdminOverview> {
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    const since = new Date(Date.now() - WEEK_MS);
    return withTenant(this.db, tenantId, async (tx) => {
      const [licences, superUsers, pendingInvites, pendingFullInvites, changes, locations, assets, requestTypes] =
        await Promise.all([
          tx.membership.groupBy({ by: ['licence'], where: { tenantId, status: 'active' }, _count: { _all: true } }),
          tx.membership.count({ where: { tenantId, status: 'active', role: 'super_user' } }),
          tx.invite.count({ where: { tenantId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } }),
          tx.invite.count({
            where: { tenantId, licence: 'full', acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
          }),
          tx.auditEvent.groupBy({
            by: ['actorMembershipId'],
            where: { tenantId, createdAt: { gte: since }, NOT: { action: { startsWith: 'auth.' } } },
            _count: { _all: true },
          }),
          tx.location.count({ where: { tenantId } }),
          tx.asset.count({ where: { tenantId } }),
          tx.requestType.count({ where: { tenantId } }),
        ]);
      const count = (licence: string) => licences.find((l) => l.licence === licence)?._count._all ?? 0;
      const activeUsers = licences.reduce((sum, l) => sum + l._count._all, 0);
      return {
        organisation: auth.membership!.tenant.name,
        plan: auth.access!.entitlements.plan,
        superUsers,
        activeUsers,
        licences: Object.fromEntries(licences.map((l) => [l.licence, l._count._all])),
        fullSeats: { used: count('full') + pendingFullInvites, limit: auth.access!.entitlements.limits.full_users },
        pendingInvites,
        changesLast7Days: { count: changes.reduce((sum, c) => sum + c._count._all, 0), people: changes.length },
        checklist: [
          {
            key: 'people',
            label: 'Invite your team',
            done: activeUsers + pendingInvites > 1,
            href: '/app/admin/users',
          },
          { key: 'sites', label: 'Add your sites', done: locations > 0, href: '/app/locations' },
          { key: 'assets', label: 'Add your assets', done: assets > 0, href: '/app/assets' },
          {
            key: 'requests',
            label: 'Set up the request catalogue',
            done: requestTypes > 0,
            href: '/app/helpdesk/settings',
          },
          { key: 'superusers', label: 'Have a second Super User', done: superUsers > 1, href: '/app/admin/users' },
        ],
      };
    });
  }

  /**
   * People in the organisation with licence, status and last sign-in, one page at a time in name order. Search and the
   * active-only switch are applied here, so a big organisation never sends everyone at once.
   */
  @Get('users')
  @RequirePermission('people.manage')
  async users(@Req() req: Request, @Query() query: unknown): Promise<AdminUsersPage> {
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    const { q, status, after, limit } = parse(adminUsersQuerySchema, query);
    // A role with data scope "own" sees only itself, as in the people list.
    const own = visibleMembers(auth);
    return withTenant(this.db, tenantId, async (tx) => {
      // A delegated admin sees themself and the people inside their own sites.
      const allowed = await administrableMembers(tx, auth);
      const where = {
        tenantId,
        // Both limits apply: a delegated admin's sites and a role's own-records scope.
        AND: [
          own,
          allowed ? { id: { in: [...allowed, auth.membership!.id] } } : {},
          ...(status === 'active' ? [{ status: 'active' }] : []),
          ...(q
            ? [
                {
                  OR: [
                    { account: { name: { contains: q, mode: 'insensitive' as const } } },
                    { account: { email: { contains: q, mode: 'insensitive' as const } } },
                    { account: { username: { contains: q, mode: 'insensitive' as const } } },
                  ],
                },
              ]
            : []),
        ],
      };
      const [rows, total, roles, held] = await Promise.all([
        tx.membership.findMany({
          where,
          include: { account: true },
          orderBy: [{ account: { name: 'asc' } }, { id: 'asc' }],
          take: limit + 1,
          ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        }),
        tx.membership.count({ where }),
        tx.role.findMany({ where: { tenantId }, select: { key: true, name: true } }),
        // The roles of everyone this person can see, not just this page, so the role choices don't depend on paging.
        tx.membership.groupBy({ by: ['role'], where: { tenantId, AND: where.AND.slice(0, 2) } }),
      ]);
      const page = rows.slice(0, limit);
      const sessions = await tx.session.groupBy({
        by: ['membershipId'],
        where: { tenantId, membershipId: { in: page.map((m) => m.id) } },
        _max: { createdAt: true },
      });
      const names = new Map(roles.map((r) => [r.key, r.name]));
      const lastSeen = new Map(sessions.map((s) => [s.membershipId, s._max.createdAt]));
      return {
        users: page.map((m): AdminUser => ({
          membershipId: m.id,
          name: m.account.name,
          email: m.account.email,
          username: shortUsername(m.account.username),
          title: m.title,
          role: m.role,
          roleLabel: names.get(m.role) ?? m.role,
          licence: m.licence,
          status: m.status as AdminUser['status'],
          lastSignIn: lastSeen.get(m.id)?.toISOString() ?? null,
        })),
        total,
        nextCursor: rows.length > limit ? page[page.length - 1]!.id : null,
        roles: held
          .map((h) => ({ key: h.role, name: names.get(h.role) ?? h.role }))
          .sort((a, b) => a.name.localeCompare(b.name, 'en-GB')),
      };
    });
  }

  /** The areas this admin may hand out, and whether they are limited to certain sites themselves. */
  @Get('site-access')
  @RequirePermission('people.manage')
  async siteAccess(@Req() req: Request): Promise<SiteAccessOverview> {
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const areas = await tx.location.findMany({
        where: {
          ...scopedLocations(auth.membership!, auth.access?.scope),
          kind: { in: ['region', 'site'] },
          status: { not: 'closed' },
        },
        select: { id: true, name: true, code: true, kind: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: 500,
      });
      return {
        delegated: isDelegated(auth),
        areas: areas.map((a) => ({ ...a, kind: a.kind as 'region' | 'site' })),
      };
    });
  }

  /** One person's site limit. A delegated admin can read only the people inside their own sites. */
  @Get('site-access/:membershipId')
  @RequirePermission('people.manage')
  async memberSiteAccess(
    @Req() req: Request,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
  ): Promise<MemberSiteAccess> {
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const allowed = await administrableMembers(tx, auth);
      if (allowed && !allowed.has(membershipId)) throw new NotFoundException();
      const member = await tx.membership.findFirst({
        where: { id: membershipId, tenantId },
        select: { id: true, role: true, locationScoped: true },
      });
      if (!member) throw new NotFoundException();
      const grants = member.locationScoped
        ? await tx.membershipSite.findMany({ where: { tenantId, membershipId }, select: { locationId: true } })
        : [];
      return {
        membershipId: member.id,
        restricted: member.locationScoped && member.role !== 'super_user',
        locationIds: grants.map((g) => g.locationId),
      };
    });
  }

  /**
   * The sites with their business calendars, for the calendars screen, one page at a time. A calendar that no longer
   * validates shows as none. The counts cover every site the person can see, so nothing is silently left out.
   */
  @Get('calendars')
  @RequirePermission('settings.manage')
  async calendars(@Req() req: Request, @Query() query: unknown): Promise<AdminCalendars> {
    const auth = req.auth!;
    const { page: requested } = parse(adminCalendarsQuerySchema, query);
    return withTenant(this.db, auth.membership!.tenantId, async (tx) => {
      const where = {
        ...scopedLocations(auth.membership!, auth.access?.scope),
        kind: 'site',
        status: { not: 'closed' },
      };
      const total = await tx.location.count({ where });
      const page = Math.min(requested, Math.max(1, Math.ceil(total / ADMIN_CALENDARS_PAGE_SIZE)));
      const rows = await tx.location.findMany({
        where,
        select: { id: true, name: true, code: true, siteCalendar: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * ADMIN_CALENDARS_PAGE_SIZE,
        take: ADMIN_CALENDARS_PAGE_SIZE,
      });
      // Counted in batches so a very large estate never has every calendar in memory at once.
      let missing = 0;
      for (let after: string | undefined; ;) {
        const batch = await tx.location.findMany({
          where,
          select: { id: true, siteCalendar: true },
          orderBy: { id: 'asc' },
          take: 1000,
          ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        });
        for (const { siteCalendar } of batch) {
          if (!siteCalendar || !siteCalendarSchema.safeParse(siteCalendar).success) missing += 1;
        }
        if (batch.length < 1000) break;
        after = batch.at(-1)!.id;
      }
      return {
        sites: rows.map(({ id, name, code, siteCalendar }) => {
          const parsed = siteCalendar ? siteCalendarSchema.safeParse(siteCalendar) : null;
          return { id, name, code, calendar: parsed?.success ? parsed.data : null };
        }),
        page,
        pageSize: ADMIN_CALENDARS_PAGE_SIZE,
        total,
        missing,
      };
    });
  }
}
