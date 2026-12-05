import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { withTenant } from '@fmstead/db';
import {
  listSiteVisitsSchema,
  siteAccessRuleSchema,
  siteInductionSchema,
  type SiteAccessRuleView,
  type SiteInductionView,
  type SiteVisitView,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { locationScope } from '../locations/location-tree';
import { withContractorWrite } from './contractor-scope';
import {
  inductionInclude,
  loadSite,
  missingInduction,
  missingVisit,
  toInduction,
  toRule,
  toVisit,
  visitInclude,
} from './site-visit-records';

const DAY_MS = 86_400_000;

/** For staff: set each site's geo-fence and induction rule, record inductions, and see who is on site. */
@Controller('site-visits')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('contractors')
export class SiteVisitsController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('contractors.read')
  list(@Req() req: Request, @Query() query: unknown): Promise<SiteVisitView[]> {
    const { locationId, contractorId, open } = parse(listSiteVisitsSchema, query);
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.siteVisit.findMany({
        where: {
          tenantId,
          locationId,
          contractorId,
          location: locationScope(auth),
          ...(open ? { signedOutAt: null } : {}),
        },
        include: visitInclude,
        orderBy: [{ signedInAt: 'desc' }, { id: 'asc' }],
        take: 200,
      });
      return rows.map(toVisit);
    });
  }

  @Get('inductions')
  @RequirePermission('contractors.read')
  inductions(@Req() req: Request, @Query() query: unknown): Promise<SiteInductionView[]> {
    const { locationId, contractorId } = parse(listSiteVisitsSchema, query);
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.siteInduction.findMany({
        where: { tenantId, locationId, contractorId, location: locationScope(auth) },
        include: inductionInclude,
        orderBy: [{ completedAt: 'desc' }, { id: 'asc' }],
        take: 200,
      });
      return rows.map(toInduction);
    });
  }

  @Post('inductions')
  @RequirePermission('contractors.manage')
  record(@Req() req: Request, @Body() body: unknown): Promise<SiteInductionView> {
    const input = parse(siteInductionSchema, body);
    return withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      await loadSite(tx, tenantId, input.locationId, auth);
      const link = await tx.contractorUser.findFirst({
        where: { tenantId, membershipId: input.membershipId },
        select: { contractorId: true },
      });
      if (!link) {
        throw new UnprocessableEntityException('That person doesn’t work for a contractor company.');
      }
      const completedAt = input.completedAt ? new Date(input.completedAt) : new Date();
      if (completedAt.getTime() > Date.now() + 60_000) {
        throw new UnprocessableEntityException('An induction can’t be dated in the future.');
      }
      const rule = await tx.siteAccessRule.findFirst({
        where: { tenantId, locationId: input.locationId },
        select: { inductionValidDays: true },
      });
      const expiresAt = rule?.inductionValidDays
        ? new Date(completedAt.getTime() + rule.inductionValidDays * DAY_MS)
        : null;
      const row = await tx.siteInduction.create({
        data: {
          tenantId,
          locationId: input.locationId,
          contractorId: link.contractorId,
          membershipId: input.membershipId,
          completedAt,
          expiresAt,
          recordedById: auth.membership!.id,
          note: input.note,
        },
        include: inductionInclude,
      });
      await audit(
        tx,
        auth,
        {
          action: 'site_induction.record',
          entityType: 'location',
          entityId: input.locationId,
          changes: { membershipId: input.membershipId, contractorId: link.contractorId },
        },
        req.ip,
      );
      return toInduction(row);
    });
  }

  @Delete('inductions/:id')
  @HttpCode(204)
  @RequirePermission('contractors.manage')
  async removeInduction(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const row = await tx.siteInduction.findFirst({ where: { tenantId, id, location: locationScope(auth) } });
      if (!row) throw missingInduction();
      await tx.siteInduction.delete({ where: { id } });
      await audit(
        tx,
        auth,
        {
          action: 'site_induction.remove',
          entityType: 'location',
          entityId: row.locationId,
          changes: { membershipId: row.membershipId },
        },
        req.ip,
      );
    });
  }

  @Get('rules/:locationId')
  @RequirePermission('contractors.read')
  rule(
    @Req() req: Request,
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<SiteAccessRuleView | null> {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      await loadSite(tx, tenantId, locationId, req.auth!);
      const row = await tx.siteAccessRule.findFirst({ where: { tenantId, locationId } });
      return row ? toRule(row) : null;
    });
  }

  @Put('rules/:locationId')
  @RequirePermission('contractors.manage')
  setRule(
    @Req() req: Request,
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() body: unknown,
  ): Promise<SiteAccessRuleView> {
    const input = parse(siteAccessRuleSchema, body);
    return withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      await loadSite(tx, tenantId, locationId, auth);
      const existing = await tx.siteAccessRule.findFirst({ where: { tenantId, locationId }, select: { id: true } });
      const row = existing
        ? await tx.siteAccessRule.update({ where: { id: existing.id }, data: { ...input, version: { increment: 1 } } })
        : await tx.siteAccessRule.create({ data: { tenantId, locationId, ...input } });
      await audit(
        tx,
        auth,
        {
          action: existing ? 'site_rule.update' : 'site_rule.create',
          entityType: 'location',
          entityId: locationId,
          changes: { radiusMetres: input.radiusMetres, inductionRequired: input.inductionRequired },
        },
        req.ip,
      );
      return toRule(row);
    });
  }

  @Delete('rules/:locationId')
  @HttpCode(204)
  @RequirePermission('contractors.manage')
  async clearRule(@Req() req: Request, @Param('locationId', ParseUUIDPipe) locationId: string): Promise<void> {
    await withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      await loadSite(tx, tenantId, locationId, auth);
      const { count } = await tx.siteAccessRule.deleteMany({ where: { tenantId, locationId } });
      if (count) {
        await audit(tx, auth, { action: 'site_rule.remove', entityType: 'location', entityId: locationId }, req.ip);
      }
    });
  }

  /** Signs someone out who left without doing it themselves. */
  @Post(':id/sign-out')
  @RequirePermission('contractors.manage')
  signOut(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<SiteVisitView> {
    return withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const visit = await tx.siteVisit.findFirst({ where: { tenantId, id, location: locationScope(auth) } });
      if (!visit) throw missingVisit();
      if (visit.signedOutAt) throw new UnprocessableEntityException('This person is already signed out.');
      const row = await tx.siteVisit.update({
        where: { id },
        data: { signedOutAt: new Date(), note: visit.note ?? 'Signed out by staff.' },
        include: visitInclude,
      });
      await audit(
        tx,
        auth,
        {
          action: 'site_visit.force_out',
          entityType: 'location',
          entityId: visit.locationId,
          changes: { visitId: id },
        },
        req.ip,
      );
      return toVisit(row);
    });
  }
}
