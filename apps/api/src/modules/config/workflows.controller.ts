import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { WORKFLOW_ENTITY_TYPES, validateWorkflow, workflowInput, type WorkflowInput } from '@fmstead/config-engine';
import { Prisma, type Tx, withTenant } from '@fmstead/db';
import { isPermission } from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { recordVersion } from '../../core/config';
import type { AuthContext } from '../../core/session';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';

const KIND = 'workflow_definition';
const entityParam = z.enum(WORKFLOW_ENTITY_TYPES);

type Row = Prisma.WorkflowDefinitionGetPayload<{ include: { states: true; transitions: true } }>;

export function present(row: Row) {
  return {
    id: row.id,
    entityType: row.entityType,
    name: row.name,
    version: row.version,
    updatedAt: row.updatedAt,
    states: [...row.states]
      .sort((a, b) => a.position - b.position || a.key.localeCompare(b.key))
      .map((s) => ({ key: s.key, label: s.label, category: s.category, initial: s.initial, position: s.position })),
    transitions: [...row.transitions]
      .sort((a, b) => a.fromKey.localeCompare(b.fromKey) || a.toKey.localeCompare(b.toKey))
      .map((t) => ({
        from: t.fromKey,
        to: t.toKey,
        label: t.label,
        permissions: t.permissions,
        requiredFields: t.requiredFields,
        requireReason: t.requireReason,
      })),
  };
}

const include = { states: true, transitions: true } as const;

/** Replaces a definition's states and moves in one go; the caller records the version. */
async function write(tx: Tx, tenantId: string, input: WorkflowInput): Promise<Row> {
  const existing = await tx.workflowDefinition.findUnique({
    where: { tenantId_entityType: { tenantId, entityType: input.entityType } },
  });
  const parts = {
    states: {
      create: input.states.map((s) => ({
        key: s.key,
        label: s.label,
        category: s.category,
        initial: s.initial,
        position: s.position,
      })),
    },
    transitions: {
      create: input.transitions.map((t) => ({
        fromKey: t.from,
        toKey: t.to,
        label: t.label,
        permissions: t.permissions,
        requiredFields: t.requiredFields,
        requireReason: t.requireReason,
      })),
    },
  };
  if (!existing)
    return tx.workflowDefinition.create({
      data: { tenantId, entityType: input.entityType, name: input.name, ...parts },
      include,
    });
  await tx.workflowState.deleteMany({ where: { workflowId: existing.id } });
  await tx.workflowTransition.deleteMany({ where: { workflowId: existing.id } });
  return tx.workflowDefinition.update({
    where: { id: existing.id },
    data: { name: input.name, version: { increment: 1 }, ...parts },
    include,
  });
}

/** Why a workflow can't be saved, in words for the administrator; empty when it can. */
export function workflowProblems(input: WorkflowInput): string[] {
  const problems = validateWorkflow(input);
  if (input.entityType === 'request' && input.states.some((s) => s.key === 'merged'))
    problems.push('"merged" is reserved for merged requests. Choose another key.');
  for (const t of input.transitions)
    for (const key of t.permissions)
      if (!isPermission(key)) problems.push(`The move "${t.label}" needs "${key}", which is not a permission.`);
  return problems;
}

export async function save(tx: Tx, auth: AuthContext, input: WorkflowInput, action: string, ip?: string) {
  const problems = workflowProblems(input);
  if (problems.length > 0) throw new UnprocessableEntityException({ code: 'invalid_workflow', problems });
  const tenantId = auth.membership!.tenantId;
  const before = await tx.workflowDefinition.findUnique({
    where: { tenantId_entityType: { tenantId, entityType: input.entityType } },
    include,
  });
  const row = await write(tx, tenantId, input);
  const snapshot = present(row) as unknown as Prisma.InputJsonValue;
  const version = await recordVersion(tx, auth, KIND, row.id, snapshot);
  await audit(
    tx,
    auth,
    {
      action,
      entityType: KIND,
      entityId: row.id,
      changes: JSON.parse(JSON.stringify({ before: before ? present(before) : null, after: present(row), version })),
    },
    ip,
  );
  return present(row);
}

/** Configurable workflows per record type (doc 02 § 0). */
@Controller('config/workflows')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('workflows')
export class WorkflowsController {
  constructor(private readonly db: PrismaService) {}

  /** Every workflow in the organisation. */
  @Get()
  @RequirePermission('settings.manage')
  async list(@Req() req: Request) {
    const tenantId = req.auth!.membership!.tenantId;
    const rows = await withTenant(this.db, tenantId, (tx) =>
      tx.workflowDefinition.findMany({ where: { tenantId }, include, orderBy: { entityType: 'asc' } }),
    );
    return rows.map(present);
  }

  @Get(':entityType')
  @RequirePermission('settings.manage')
  async get(@Param('entityType') entityType: string, @Req() req: Request) {
    const type = parse(entityParam, entityType);
    const tenantId = req.auth!.membership!.tenantId;
    const row = await withTenant(this.db, tenantId, (tx) =>
      tx.workflowDefinition.findUnique({ where: { tenantId_entityType: { tenantId, entityType: type } }, include }),
    );
    if (!row) throw new NotFoundException();
    return present(row);
  }

  /** Saves the whole workflow. Each save is a new version, so it can be rolled back. */
  @Put(':entityType')
  @RequirePermission('settings.manage')
  async put(@Param('entityType') entityType: string, @Body() body: unknown, @Req() req: Request) {
    const type = parse(entityParam, entityType);
    const input = parse(workflowInput, body);
    if (input.entityType !== type)
      throw new UnprocessableEntityException({
        code: 'entity_type_mismatch',
        message: 'The record type must match the address.',
      });
    const auth = req.auth!;
    return withTenant(this.db, auth.membership!.tenantId, (tx) => save(tx, auth, input, 'workflow.saved', req.ip));
  }

  @Get(':entityType/versions')
  @RequirePermission('settings.manage')
  async versions(@Param('entityType') entityType: string, @Req() req: Request) {
    const type = parse(entityParam, entityType);
    const tenantId = req.auth!.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const row = await tx.workflowDefinition.findUnique({
        where: { tenantId_entityType: { tenantId, entityType: type } },
      });
      if (!row) throw new NotFoundException();
      return tx.configVersion.findMany({
        where: { tenantId, kind: KIND, entityId: row.id },
        orderBy: { version: 'desc' },
      });
    });
  }

  /** Puts the workflow back as it was at an earlier version. The rollback is itself a new version. */
  @Post(':entityType/rollback')
  @HttpCode(200)
  @RequirePermission('settings.manage')
  async rollback(@Param('entityType') entityType: string, @Body() body: unknown, @Req() req: Request) {
    const type = parse(entityParam, entityType);
    const { version } = parse(z.object({ version: z.number().int().positive() }), body);
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const row = await tx.workflowDefinition.findUnique({
        where: { tenantId_entityType: { tenantId, entityType: type } },
      });
      if (!row) throw new NotFoundException();
      const target = await tx.configVersion.findFirst({ where: { tenantId, kind: KIND, entityId: row.id, version } });
      if (!target) throw new NotFoundException({ code: 'version_not_found' });
      const input = workflowInput.parse(target.data);
      return save(tx, auth, input, 'workflow.rolled_back', req.ip);
    });
  }
}
