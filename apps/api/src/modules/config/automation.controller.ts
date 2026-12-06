import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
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
import { z } from 'zod';
import {
  AUTOMATION_ENTITY_TYPES,
  AUTOMATION_TRIGGERS,
  MAX_RULES_PER_ORGANISATION,
  automationRuleInput,
  evaluateRule,
  validateAutomationRule,
  type AutomationRuleInput,
} from '@fmstead/config-engine';
import { Prisma, type Tx, withTenant } from '@fmstead/db';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { recordVersion } from '../../core/config';
import { PrismaService } from '../../core/prisma.service';
import type { AuthContext } from '../../core/session';
import { parse } from '../../core/validation';

const KIND = 'automation_rule';

type Row = Prisma.AutomationRuleGetPayload<object>;

export function present(row: Row) {
  return {
    id: row.id,
    name: row.name,
    entityType: row.entityType,
    trigger: row.trigger,
    match: row.match,
    conditions: row.conditions,
    actions: row.actions,
    enabled: row.enabled,
    version: row.version,
    updatedAt: row.updatedAt,
  };
}

const snapshot = (row: Row) => JSON.parse(JSON.stringify(present(row))) as Prisma.InputJsonValue;

function check(input: AutomationRuleInput) {
  const problems = validateAutomationRule(input);
  if (problems.length > 0) throw new UnprocessableEntityException({ code: 'invalid_rule', problems });
}

const testBody = z.object({
  /** A sample record, as the rule would see it. Custom fields sit under `custom`. */
  record: z.record(z.string(), z.unknown()),
  /** Rules already run in this chain, to try loop protection. */
  chain: z.array(z.string().max(64)).max(10).default([]),
});

const listQuery = z.object({
  entityType: z.enum(AUTOMATION_ENTITY_TYPES).optional(),
  trigger: z.enum(AUTOMATION_TRIGGERS).optional(),
});

/** Automation rules: when, if, then (doc 02 § 0). Switched off when created; a test run never changes anything. */
@Controller('config/automation')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('workflows')
export class AutomationController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('settings.manage')
  async list(@Query() query: unknown, @Req() req: Request) {
    const q = parse(listQuery, query);
    const tenantId = req.auth!.membership!.tenantId;
    const rows = await withTenant(this.db, tenantId, (tx) =>
      tx.automationRule.findMany({ where: { tenantId, ...q }, orderBy: [{ entityType: 'asc' }, { name: 'asc' }] }),
    );
    return rows.map(present);
  }

  @Get(':id')
  @RequirePermission('settings.manage')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const tenantId = req.auth!.membership!.tenantId;
    const row = await withTenant(this.db, tenantId, (tx) => tx.automationRule.findFirst({ where: { id, tenantId } }));
    if (!row) throw new NotFoundException();
    return present(row);
  }

  @Post()
  @RequirePermission('settings.manage')
  async create(@Body() body: unknown, @Req() req: Request) {
    const input = parse(automationRuleInput, body);
    check(input);
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      if ((await tx.automationRule.count({ where: { tenantId } })) >= MAX_RULES_PER_ORGANISATION)
        throw new ConflictException({
          code: 'too_many_rules',
          message: `An organisation can have up to ${MAX_RULES_PER_ORGANISATION} automation rules.`,
        });
      const row = await tx.automationRule.create({
        data: { tenantId, ...input, enabled: false, createdById: auth.membership!.id },
      });
      await recordVersion(tx, auth, KIND, row.id, snapshot(row));
      await audit(
        tx,
        auth,
        { action: 'automation.created', entityType: KIND, entityId: row.id, changes: { after: snapshot(row) } },
        req.ip,
      );
      return present(row);
    });
  }

  /** Saves the whole rule. Each save is a new version, so it can be put back. */
  @Put(':id')
  @RequirePermission('settings.manage')
  async put(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Req() req: Request) {
    const input = parse(automationRuleInput, body);
    check(input);
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    return withTenant(this.db, tenantId, (tx) => this.write(tx, auth, id, input, 'automation.saved', req.ip));
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('settings.manage')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    await withTenant(this.db, tenantId, async (tx) => {
      const row = await tx.automationRule.findFirst({ where: { id, tenantId } });
      if (!row) throw new NotFoundException();
      await tx.automationRule.delete({ where: { id } });
      await audit(
        tx,
        auth,
        { action: 'automation.deleted', entityType: KIND, entityId: id, changes: { before: snapshot(row) } },
        req.ip,
      );
    });
  }

  @Get(':id/versions')
  @RequirePermission('settings.manage')
  async versions(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const tenantId = req.auth!.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.configVersion.findMany({
        where: { tenantId, kind: KIND, entityId: id },
        orderBy: { version: 'desc' },
      });
      if (rows.length === 0) throw new NotFoundException();
      return rows;
    });
  }

  /** Puts a rule back as it was. It comes back switched off, so nothing starts running without someone choosing it. */
  @Post(':id/rollback')
  @HttpCode(200)
  @RequirePermission('settings.manage')
  async rollback(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Req() req: Request) {
    const { version } = parse(z.object({ version: z.number().int().positive() }), body);
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const old = await tx.configVersion.findFirst({ where: { tenantId, kind: KIND, entityId: id, version } });
      if (!old) throw new NotFoundException();
      const input = parse(automationRuleInput, { ...(old.data as object), enabled: false });
      check(input);
      return this.write(tx, auth, id, input, 'automation.rolled_back', req.ip);
    });
  }

  /**
   * Tries the rule on a sample record and says what it would do. Nothing is changed or sent; the result is
   * kept in the run history as a test.
   */
  @Post(':id/test')
  @HttpCode(200)
  @RequirePermission('settings.manage')
  async test(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Req() req: Request) {
    const sample = parse(testBody, body);
    const tenantId = req.auth!.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const rule = await tx.automationRule.findFirst({ where: { id, tenantId } });
      if (!rule) throw new NotFoundException();
      const parsed = automationRuleInput.parse(rule);
      const result = evaluateRule(
        {
          id: rule.id,
          entityType: parsed.entityType,
          trigger: parsed.trigger,
          match: parsed.match,
          conditions: parsed.conditions,
          actions: parsed.actions,
        },
        {
          entityType: parsed.entityType,
          entityId: 'test',
          trigger: parsed.trigger,
          record: sample.record,
          chain: sample.chain,
        },
      );
      const run = await tx.automationRun.create({
        data: {
          tenantId,
          ruleId: id,
          mode: 'test',
          entityType: rule.entityType,
          entityId: null,
          trigger: rule.trigger,
          outcome: result.outcome,
          depth: sample.chain.length,
          details: JSON.parse(
            JSON.stringify({ conditions: result.conditions, actions: result.actions, reason: result.reason }),
          ),
        },
      });
      return { runId: run.id, ...result };
    });
  }

  /** The most recent runs of a rule, tests and real runs. */
  @Get(':id/runs')
  @RequirePermission('settings.manage')
  async runs(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const tenantId = req.auth!.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      if (!(await tx.automationRule.findFirst({ where: { id, tenantId }, select: { id: true } })))
        throw new NotFoundException();
      return tx.automationRun.findMany({
        where: { tenantId, ruleId: id },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
    });
  }

  private async write(tx: Tx, auth: AuthContext, id: string, input: AutomationRuleInput, action: string, ip?: string) {
    const tenantId = auth.membership!.tenantId;
    const before = await tx.automationRule.findFirst({ where: { id, tenantId } });
    if (!before) throw new NotFoundException();
    const row = await tx.automationRule.update({
      where: { id },
      data: { ...input, version: { increment: 1 } },
    });
    const version = await recordVersion(tx, auth, KIND, row.id, snapshot(row));
    await audit(
      tx,
      auth,
      {
        action,
        entityType: KIND,
        entityId: row.id,
        changes: { before: snapshot(before), after: snapshot(row), version },
      },
      ip,
    );
    return present(row);
  }
}
