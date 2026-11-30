import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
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
import { withTenant, type Tx } from '@fmstead/db';
import {
  addDays,
  COMPLIANCE_SCHEME_RESULTS,
  COMPLIANCE_STATUSES,
  complianceCertificateSchema,
  complianceRequirementQuerySchema,
  complianceRequirementSchema,
  REMEDIAL_DEFAULT_DAYS,
  updateComplianceRequirementSchema,
  type ComplianceResultScheme,
  type ComplianceStatus,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { assetScope } from '../assets/asset-scope';
import {
  loadRequirement,
  requirementInclude,
  requirementScope,
  today,
  toRequirement,
  toRequirementDetail,
} from './compliance-records';
import { missingRequirement, missingType, staleRecord, visibleLocation, withComplianceWrite } from './compliance-scope';

const MAX_LIST = 1000;

/** Someone who can be made responsible: an active member of this organisation. */
async function assertResponsible(tx: Tx, tenantId: string, memberId: string | null | undefined) {
  if (!memberId) return;
  const member = await tx.membership.findFirst({
    where: { tenantId, id: memberId, status: 'active' },
    select: { id: true },
  });
  if (!member) throw new UnprocessableEntityException('Choose an active member of this organisation as responsible.');
}

/** What is required where, and the certificates and remedial actions that evidence it. */
@Controller('compliance/requirements')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('compliance_basic')
export class ComplianceRequirementsController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('compliance.read')
  list(
    @Req() req: Request,
    @Query('locationId') locationId?: string,
    @Query('typeId') typeId?: string,
    @Query('status') status?: string,
    @Query('retired') retired?: string,
  ) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    const filters = parse(complianceRequirementQuerySchema, { locationId, typeId });
    const wanted = COMPLIANCE_STATUSES.find((s) => s === status);
    if (status && !wanted) throw new UnprocessableEntityException('Unknown status.');
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.complianceRequirement.findMany({
        where: {
          AND: [
            requirementScope(auth),
            { active: retired === '1' ? undefined : true },
            filters.locationId ? { locationId: filters.locationId } : {},
            filters.typeId ? { typeId: filters.typeId } : {},
          ],
        },
        include: requirementInclude,
        orderBy: [{ location: { name: 'asc' } }, { type: { name: 'asc' } }, { id: 'asc' }],
        take: MAX_LIST,
      });
      const now = today();
      const all = rows.map((row) => toRequirement(row, now));
      return wanted ? all.filter((row) => row.status === (wanted satisfies ComplianceStatus)) : all;
    });
  }

  /** The people who can be made responsible: active members whose role can read compliance. */
  @Get('responsible-options')
  @RequirePermission('compliance.manage')
  responsibleOptions(@Req() req: Request): Promise<{ id: string; name: string; role: string }[]> {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const [members, roles] = await Promise.all([
        tx.membership.findMany({
          where: { tenantId, status: 'active' },
          select: { id: true, role: true, account: { select: { name: true } } },
        }),
        tx.role.findMany({ where: { tenantId }, select: { key: true, name: true, permissions: true } }),
      ]);
      const readers = new Map(
        roles.filter((role) => role.permissions.includes('compliance.read')).map((role) => [role.key, role.name]),
      );
      return members
        .filter((member) => readers.has(member.role))
        .map((member) => ({ id: member.id, name: member.account.name, role: readers.get(member.role)! }))
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    });
  }

  @Get(':id')
  @RequirePermission('compliance.read')
  detail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const auth = req.auth!;
    return withTenant(this.db, auth.membership!.tenantId, async (tx) => {
      const row = await loadRequirement(tx, auth, id);
      if (!row) throw missingRequirement();
      return toRequirementDetail(row);
    });
  }

  @Post()
  @RequirePermission('compliance.manage')
  create(@Req() req: Request, @Body() body: unknown) {
    const input = parse(complianceRequirementSchema, body);
    return withComplianceWrite(this.db, req.auth!, 'compliance.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const type = await tx.complianceType.findFirst({ where: { tenantId, id: input.typeId, active: true } });
      if (!type) throw missingType();
      await visibleLocation(tx, auth, input.locationId);
      const assetId = input.assetId ?? null;
      if (type.appliesTo === 'asset') {
        if (!assetId) throw new UnprocessableEntityException('Choose the asset this applies to.');
        const asset = await tx.asset.findFirst({
          where: { ...assetScope(auth), id: assetId },
          select: { locationId: true },
        });
        if (!asset) throw new UnprocessableEntityException('Choose an asset you can see.');
        if (asset.locationId !== input.locationId) {
          throw new UnprocessableEntityException('The asset is not at that location.');
        }
      } else if (assetId) {
        throw new UnprocessableEntityException('This type applies to a place, not an asset.');
      }
      await assertResponsible(tx, tenantId, input.responsibleId);
      const same = await tx.complianceRequirement.findFirst({
        where: { tenantId, typeId: type.id, locationId: input.locationId, assetId, active: true },
        select: { id: true },
      });
      if (same) throw new ConflictException('That requirement is already in the register.');
      const row = await tx.complianceRequirement.create({
        data: {
          tenantId,
          typeId: type.id,
          locationId: input.locationId,
          assetId,
          responsibleId: input.responsibleId ?? null,
          contractorName: input.contractorName ?? null,
          notApplicable: input.notApplicable,
          notApplicableWhy: input.notApplicable ? (input.notApplicableWhy ?? null) : null,
          firstDueOn: input.firstDueOn ? new Date(input.firstDueOn) : null,
          notes: input.notes ?? null,
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'compliance_requirement.create',
          entityType: 'compliance_requirement',
          entityId: row.id,
          changes: { type: type.name, locationId: input.locationId, assetId, notApplicable: input.notApplicable },
        },
        req.ip,
      );
      return toRequirementDetail((await loadRequirement(tx, auth, row.id))!);
    });
  }

  @Put(':id')
  @RequirePermission('compliance.manage')
  update(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(updateComplianceRequirementSchema, body);
    return withComplianceWrite(this.db, req.auth!, 'compliance.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const before = await loadRequirement(tx, auth, id);
      if (!before || !before.active) throw missingRequirement();
      if (before.version !== input.version) throw staleRecord('requirement');
      await assertResponsible(tx, tenantId, input.responsibleId);
      await tx.complianceRequirement.update({
        where: { id },
        data: {
          responsibleId: input.responsibleId ?? null,
          contractorName: input.contractorName ?? null,
          notApplicable: input.notApplicable,
          notApplicableWhy: input.notApplicable ? (input.notApplicableWhy ?? null) : null,
          firstDueOn: input.firstDueOn ? new Date(input.firstDueOn) : null,
          notes: input.notes ?? null,
          version: { increment: 1 },
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'compliance_requirement.update',
          entityType: 'compliance_requirement',
          entityId: id,
          changes: {
            before: { notApplicable: before.notApplicable, responsibleId: before.responsibleId },
            after: { notApplicable: input.notApplicable, responsibleId: input.responsibleId ?? null },
          },
        },
        req.ip,
      );
      return toRequirementDetail((await loadRequirement(tx, auth, id))!);
    });
  }

  /** Takes the requirement off the register. Its certificates and actions are kept. */
  @Delete(':id')
  @RequirePermission('compliance.manage')
  remove(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withComplianceWrite(this.db, req.auth!, 'compliance.manage', async (tx, auth) => {
      const row = await loadRequirement(tx, auth, id);
      if (!row || !row.active) throw missingRequirement();
      await tx.complianceRequirement.update({ where: { id }, data: { active: false, version: { increment: 1 } } });
      await audit(
        tx,
        auth,
        {
          action: 'compliance_requirement.remove',
          entityType: 'compliance_requirement',
          entityId: id,
          changes: { type: row.type.name, location: row.location.name },
        },
        req.ip,
      );
      return { ok: true };
    });
  }

  /**
   * Records a certificate. Defects it found become remedial actions in the same step, due by the date given or the
   * severity's default (C1 immediately, C2 and FI in 28 days, C3 in 180).
   */
  @Post(':id/certificates')
  @RequirePermission('compliance.manage')
  addCertificate(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(complianceCertificateSchema, body);
    return withComplianceWrite(this.db, req.auth!, 'compliance.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const requirement = await loadRequirement(tx, auth, id);
      if (!requirement || !requirement.active) throw missingRequirement();
      if (requirement.notApplicable) {
        throw new UnprocessableEntityException('This requirement is marked not applicable. Change that first.');
      }
      const scheme = requirement.type.resultScheme as ComplianceResultScheme;
      if (!COMPLIANCE_SCHEME_RESULTS[scheme].includes(input.result)) {
        throw new UnprocessableEntityException('That result is not one this type of check can record.');
      }
      if (input.issuedOn > addDays(today(), 1)) {
        throw new UnprocessableEntityException('A certificate cannot be issued in the future.');
      }
      const certificate = await tx.complianceCertificate.create({
        data: {
          tenantId,
          requirementId: id,
          reference: input.reference ?? null,
          issuedOn: new Date(input.issuedOn),
          expiresOn: input.expiresOn ? new Date(input.expiresOn) : null,
          result: input.result,
          issuedBy: input.issuedBy ?? null,
          notes: input.notes ?? null,
          createdById: auth.membership!.id,
        },
      });
      for (const defect of input.remedials) {
        await tx.complianceRemedial.create({
          data: {
            tenantId,
            requirementId: id,
            certificateId: certificate.id,
            title: defect.title,
            description: defect.description ?? null,
            severity: defect.severity,
            dueOn: new Date(defect.dueOn ?? addDays(input.issuedOn, REMEDIAL_DEFAULT_DAYS[defect.severity])),
          },
        });
      }
      await audit(
        tx,
        auth,
        {
          action: 'compliance_certificate.create',
          entityType: 'compliance_certificate',
          entityId: certificate.id,
          changes: {
            requirementId: id,
            result: input.result,
            issuedOn: input.issuedOn,
            expiresOn: input.expiresOn ?? null,
            remedials: input.remedials.length,
          },
        },
        req.ip,
      );
      return toRequirementDetail((await loadRequirement(tx, auth, id))!);
    });
  }
}
