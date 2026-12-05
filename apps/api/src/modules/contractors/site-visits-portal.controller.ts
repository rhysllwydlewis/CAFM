import { Body, Controller, Get, Post, Req, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { withTenant } from '@fmstead/db';
import {
  distanceMetres,
  siteSignInSchema,
  siteSignOutSchema,
  type PortalSiteVisits,
  type SiteVisitView,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { withContractorWrite } from './contractor-scope';
import { hasCurrentInduction, loadSite, myCompany, toVisit, visitInclude } from './site-visit-records';

/** The contractor portal's site sign-in: see where you are signed in, sign in to a site and sign out. */
@Controller('contractor-portal/site-visits')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('contractors')
export class SiteVisitsPortalController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('site_visits.record')
  overview(@Req() req: Request): Promise<PortalSiteVisits> {
    const auth = req.auth!;
    const { tenantId, id: membershipId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const { contractorId } = await myCompany(tx, auth);
      const now = new Date();
      const [rules, jobSites, mine] = await Promise.all([
        tx.siteAccessRule.findMany({ where: { tenantId }, include: { location: { select: { name: true } } } }),
        tx.workOrder.findMany({
          where: { tenantId, contractorId },
          select: { locationId: true },
          distinct: ['locationId'],
          take: 50,
        }),
        tx.siteVisit.findMany({
          where: { tenantId, membershipId },
          include: visitInclude,
          orderBy: [{ signedInAt: 'desc' }, { id: 'asc' }],
          take: 20,
        }),
      ]);
      const ruleFor = new Map(rules.map((rule) => [rule.locationId, rule]));
      const ids = [...new Set([...ruleFor.keys(), ...jobSites.map((row) => row.locationId)])];
      const sites = await tx.location.findMany({
        where: { tenantId, id: { in: ids }, kind: 'site' },
        select: { id: true, name: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      const inductions = await tx.siteInduction.findMany({
        where: {
          tenantId,
          membershipId,
          locationId: { in: ids },
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        select: { locationId: true },
      });
      const inducted = new Set(inductions.map((row) => row.locationId));
      const views = mine.map(toVisit);
      return {
        current: views.find((visit) => visit.signedOutAt === null) ?? null,
        sites: sites.map((site) => {
          const rule = ruleFor.get(site.id);
          return {
            locationId: site.id,
            name: site.name,
            geoChecked: Boolean(rule),
            inductionRequired: rule?.inductionRequired ?? false,
            inducted: inducted.has(site.id),
          };
        }),
        recent: views.filter((visit) => visit.signedOutAt !== null).slice(0, 10),
      };
    });
  }

  @Post('sign-in')
  @RequirePermission('site_visits.record')
  signIn(@Req() req: Request, @Body() body: unknown): Promise<SiteVisitView> {
    const input = parse(siteSignInSchema, body);
    return withContractorWrite(this.db, req.auth!, 'site_visits.record', async (tx, auth) => {
      const { tenantId, id: membershipId } = auth.membership!;
      const { contractorId, status } = await myCompany(tx, auth);
      if (status !== 'approved') {
        throw new UnprocessableEntityException('Your company isn’t approved, so it can’t sign in to a site.');
      }
      const site = await loadSite(tx, tenantId, input.locationId);
      const open = await tx.siteVisit.findFirst({
        where: { tenantId, membershipId, signedOutAt: null },
        include: { location: { select: { name: true } } },
      });
      if (open) {
        throw new UnprocessableEntityException(`You are still signed in at ${open.location.name}. Sign out first.`);
      }
      const rule = await tx.siteAccessRule.findFirst({ where: { tenantId, locationId: site.id } });
      let distance: number | null = null;
      if (rule) {
        if (!input.position) {
          throw new UnprocessableEntityException(
            'This site checks where you are. Allow your device to share its location and try again.',
          );
        }
        distance = distanceMetres(input.position, rule);
        if (distance > rule.radiusMetres) {
          throw new UnprocessableEntityException(
            `You are ${distance} metres from ${site.name}. You can sign in within ${rule.radiusMetres} metres.`,
          );
        }
        if (rule.inductionRequired && !(await hasCurrentInduction(tx, tenantId, site.id, membershipId, new Date()))) {
          throw new UnprocessableEntityException(
            `You need a current induction for ${site.name} before you can sign in. Ask the site team.`,
          );
        }
      }
      const row = await tx.siteVisit.create({
        data: {
          tenantId,
          locationId: site.id,
          contractorId,
          membershipId,
          inDistanceM: distance,
          inChecked: distance !== null,
          note: input.note,
        },
        include: visitInclude,
      });
      await audit(
        tx,
        auth,
        {
          action: 'site_visit.sign_in',
          entityType: 'location',
          entityId: site.id,
          changes: { contractorId, distanceM: distance },
        },
        req.ip,
      );
      return toVisit(row);
    });
  }

  @Post('sign-out')
  @RequirePermission('site_visits.record')
  signOut(@Req() req: Request, @Body() body: unknown): Promise<SiteVisitView> {
    const { position } = parse(siteSignOutSchema, body ?? {});
    return withContractorWrite(this.db, req.auth!, 'site_visits.record', async (tx, auth) => {
      const { tenantId, id: membershipId } = auth.membership!;
      await myCompany(tx, auth);
      const open = await tx.siteVisit.findFirst({ where: { tenantId, membershipId, signedOutAt: null } });
      if (!open) throw new UnprocessableEntityException('You aren’t signed in to a site.');
      // Leaving is never blocked: the distance is recorded when a position is sent and the site has a fence.
      const rule = await tx.siteAccessRule.findFirst({ where: { tenantId, locationId: open.locationId } });
      const distance = position && rule ? distanceMetres(position, rule) : null;
      const row = await tx.siteVisit.update({
        where: { id: open.id },
        data: { signedOutAt: new Date(), outDistanceM: distance, outChecked: distance !== null },
        include: visitInclude,
      });
      await audit(
        tx,
        auth,
        {
          action: 'site_visit.sign_out',
          entityType: 'location',
          entityId: open.locationId,
          changes: { visitId: open.id, distanceM: distance },
        },
        req.ip,
      );
      return toVisit(row);
    });
  }
}
