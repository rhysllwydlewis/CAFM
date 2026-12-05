import {
  Body,
  ConflictException,
  Controller,
  BadRequestException,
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
import { withTenant, type Tx } from '@fmstead/db';
import type { Hazard, PortalRams } from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import type { AuthContext } from '../../core/session';
import { withSafetyWrite } from './safety-scope';

const dayOf = (value: Date) => value.toISOString().slice(0, 10);

/** The company the signed-in contractor works for. Anyone who isn't tied to a company is refused. */
async function myCompanyId(tx: Tx, auth: AuthContext): Promise<string> {
  const { tenantId, id } = auth.membership!;
  const link = await tx.contractorUser.findFirst({
    where: { tenantId, membershipId: id },
    select: { contractorId: true },
  });
  if (!link) {
    throw new ForbiddenException({
      code: 'not_a_contractor',
      message: 'Your account isn’t linked to a contractor company.',
    });
  }
  return link.contractorId;
}

const include = {
  location: { select: { id: true, name: true } },
  versions: true,
  acknowledgements: true,
} as const;

/** A company's approved RAMS. Retired ones, and ones nobody has approved yet, aren't shown to the company. */
async function companyRams(tx: Tx, tenantId: string, contractorId: string, id?: string) {
  return tx.rams.findMany({
    where: {
      tenantId,
      contractorId,
      approvedVersion: { not: null },
      status: { not: 'retired' },
      ...(id ? { id } : {}),
    },
    include,
    orderBy: { number: 'asc' },
    take: 200,
  });
}
type Row = Awaited<ReturnType<typeof companyRams>>[number];

function toPortal(row: Row, membershipId: string, today: string): PortalRams | null {
  const version = row.versions.find((entry) => entry.version === row.approvedVersion);
  if (!version) return null;
  const forVersion = row.acknowledgements.filter((entry) => entry.version === version.version);
  const mine = forVersion.find((entry) => entry.membershipId === membershipId);
  const validUntil = version.validUntil ? dayOf(version.validUntil) : null;
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    location: row.location,
    version: version.version,
    activity: version.activity,
    hazards: version.hazards as unknown as Hazard[],
    methodSteps: version.methodSteps,
    ppe: version.ppe,
    emergency: version.emergency,
    validUntil,
    expired: validUntil !== null && validUntil < today,
    acknowledged: !!mine,
    acknowledgedAt: mine?.acknowledgedAt.toISOString() ?? null,
    acknowledgedCount: forVersion.length,
  };
}

/** The contractor portal's method statements: read the approved RAMS written for the company and confirm it. */
@Controller('contractor-portal/rams')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('health_safety')
export class RamsPortalController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('rams.acknowledge')
  list(@Req() req: Request): Promise<{ items: PortalRams[] }> {
    const { tenantId, id } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const contractorId = await myCompanyId(tx, req.auth!);
      const today = dayOf(new Date());
      const rows = await companyRams(tx, tenantId, contractorId);
      return { items: rows.map((row) => toPortal(row, id, today)).filter((row): row is PortalRams => row !== null) };
    });
  }

  /** Confirms the signed-in person has read the approved version. Doing it twice changes nothing. */
  @Post(':id/acknowledge')
  @RequirePermission('rams.acknowledge')
  acknowledge(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { version?: unknown },
  ): Promise<PortalRams> {
    const version = body?.version;
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
      throw new BadRequestException({ code: 'version_required', message: 'Say which version you have read.' });
    }
    return withSafetyWrite(this.db, req.auth!, 'rams.acknowledge', async (tx, auth) => {
      const { tenantId, id: membershipId } = auth.membership!;
      const contractorId = await myCompanyId(tx, auth);
      const today = dayOf(new Date());
      const [row] = await companyRams(tx, tenantId, contractorId, id);
      const current = row ? toPortal(row, membershipId, today) : null;
      if (!row || !current) throw new NotFoundException({ code: 'rams_not_found', message: 'RAMS not found.' });
      if (current.version !== version) {
        throw new ConflictException({
          code: 'rams_version_changed',
          message: 'A newer version has been approved. Reload the page and read it before you confirm.',
        });
      }
      if (current.expired) {
        throw new UnprocessableEntityException('This RAMS’s approval has run out. Ask the organisation to renew it.');
      }
      if (!current.acknowledged) {
        const account = await tx.account.findFirst({
          where: { memberships: { some: { id: membershipId, tenantId } } },
          select: { name: true },
        });
        await tx.ramsAcknowledgement.create({
          data: {
            tenantId,
            ramsId: row.id,
            version: current.version,
            contractorId,
            membershipId,
            personName: account?.name ?? 'Unknown',
          },
        });
        await audit(
          tx,
          auth,
          {
            action: 'rams.acknowledge',
            entityType: 'rams',
            entityId: row.id,
            changes: { number: row.number, version: current.version },
          },
          req.ip,
        );
      }
      const [fresh] = await companyRams(tx, tenantId, contractorId, id);
      return toPortal(fresh!, membershipId, today)!;
    });
  }
}
