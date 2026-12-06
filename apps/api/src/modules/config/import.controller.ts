import { Body, Controller, HttpCode, Post, Req, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import {
  DEFAULT_SEQUENCES,
  diffSnapshots,
  fieldDefinitionInput,
  validateFormat,
  workflowInput,
  type SnapshotChange,
} from '@fmstead/config-engine';
import { Prisma, type Tx, withTenant } from '@fmstead/db';
import { feature } from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { recordVersion } from '../../core/config';
import type { AuthContext } from '../../core/session';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { CONFIG_EXPORT_FORMAT } from './export.controller';
import { assertFieldSlot, snapshot as fieldSnapshot } from './fields.controller';
import { setSequence } from './numbering.controller';
import { present, save as saveWorkflow, workflowProblems } from './workflows.controller';

const importFile = z.object({
  format: z.literal(CONFIG_EXPORT_FORMAT, { error: 'This is not a configuration export from this product.' }),
  fields: z.array(z.unknown()).max(500).default([]),
  numbering: z
    .array(z.object({ key: z.string().max(64), format: z.string().max(200) }))
    .max(50)
    .default([]),
  workflows: z.array(z.unknown()).max(10).default([]),
});
const body = z.object({ config: importFile });

type Action = 'create' | 'update' | 'reactivate' | 'unchanged';
interface Item {
  kind: 'field' | 'numbering' | 'workflow';
  /** Which record the change is to, in words for the preview. */
  name: string;
  action: Action;
  changes: SnapshotChange[];
}
interface Planned {
  item: Item;
  /** Writes the change; only called when applying. */
  run?: (tx: Tx, auth: AuthContext, ip?: string) => Promise<void>;
}

/** The parts of a stored field that an import sets. */
function fieldShape(row: { label: string; type: string; required: boolean } & Record<string, unknown>) {
  return {
    label: row.label,
    type: row.type,
    required: row.required,
    helpText: row.helpText ?? undefined,
    options: row.options ?? undefined,
    min: row.min ?? undefined,
    max: row.max ?? undefined,
    maxLength: row.maxLength ?? undefined,
  };
}

/**
 * Works out what importing a file would change, without changing anything. The same plan is what an
 * apply writes, so the preview and the result can't differ.
 */
async function plan(tx: Tx, auth: AuthContext, file: z.infer<typeof importFile>) {
  const tenantId = auth.membership!.tenantId;
  const entitlements = auth.access!.entitlements;
  const planned: Planned[] = [];
  const problems: string[] = [];

  if (file.fields.length > 0 && !feature(entitlements, 'custom_fields'))
    problems.push('Your plan does not include custom fields, so the fields in this file cannot be imported.');
  else {
    const existing = await tx.fieldDefinition.findMany({ where: { tenantId } });
    const byKey = new Map(existing.map((f) => [`${f.entityType}.${f.key}`, f]));
    const seen = new Set<string>();
    let slots = 0;
    for (const [i, raw] of file.fields.entries()) {
      const parsed = fieldDefinitionInput.safeParse(raw);
      if (!parsed.success) {
        problems.push(`Field ${i + 1}: ${parsed.error.issues.map((x) => x.message).join('; ')}.`);
        continue;
      }
      const input = parsed.data;
      const name = `${input.entityType}.${input.key}`;
      if (seen.has(name)) {
        problems.push(`The field "${name}" appears twice in the file.`);
        continue;
      }
      seen.add(name);
      const next = fieldShape(input);
      const row = byKey.get(name);
      if (!row) {
        slots += 1;
        planned.push({
          item: { kind: 'field', name, action: 'create', changes: diffSnapshots(undefined, next) },
          run: async (t, a, ip) => {
            await assertFieldSlot(t, a.access!, tenantId);
            const created = await t.fieldDefinition.create({
              data: { ...input, tenantId, options: input.options ?? Prisma.JsonNull },
            });
            const version = await recordVersion(t, a, 'field_definition', created.id, fieldSnapshot(created));
            await audit(
              t,
              a,
              {
                action: 'field.created',
                entityType: 'field_definition',
                entityId: created.id,
                changes: { after: fieldSnapshot(created), version, imported: true },
              },
              ip,
            );
          },
        });
        continue;
      }
      if (row.type !== input.type) {
        problems.push(
          `The field "${name}" is a ${row.type} here and a ${input.type} in the file. A field's type can't change.`,
        );
        continue;
      }
      const changes = diffSnapshots(fieldShape(row), next);
      const reactivate = !row.active;
      if (changes.length === 0 && !reactivate) {
        planned.push({ item: { kind: 'field', name, action: 'unchanged', changes } });
        continue;
      }
      if (reactivate) slots += 1;
      planned.push({
        item: { kind: 'field', name, action: reactivate ? 'reactivate' : 'update', changes },
        run: async (t, a, ip) => {
          if (reactivate) await assertFieldSlot(t, a.access!, tenantId);
          const updated = await t.fieldDefinition.update({
            where: { id: row.id },
            data: {
              label: input.label,
              required: input.required,
              helpText: input.helpText ?? null,
              options: input.options ?? Prisma.JsonNull,
              min: input.min ?? null,
              max: input.max ?? null,
              maxLength: input.maxLength ?? null,
              active: true,
            },
          });
          const version = await recordVersion(t, a, 'field_definition', row.id, fieldSnapshot(updated));
          await audit(
            t,
            a,
            {
              action: 'field.updated',
              entityType: 'field_definition',
              entityId: row.id,
              changes: { before: fieldSnapshot(row), after: fieldSnapshot(updated), version, imported: true },
            },
            ip,
          );
        },
      });
    }
    const limit = entitlements.limits.custom_fields;
    if (limit !== null && slots > 0) {
      const active = existing.filter((f) => f.active).length;
      if (active + slots > limit)
        problems.push(
          `Your plan includes ${limit} custom fields and ${active} are in use. This file would add ${slots}.`,
        );
    }
  }

  const sequences = await tx.numberSequence.findMany({ where: { tenantId } });
  const formats = new Map(sequences.map((s) => [s.key, s.format]));
  const seenKeys = new Set<string>();
  for (const entry of file.numbering) {
    if (!Object.hasOwn(DEFAULT_SEQUENCES, entry.key)) {
      problems.push(`"${entry.key}" is not a reference number this product uses.`);
      continue;
    }
    if (seenKeys.has(entry.key)) {
      problems.push(`The reference number "${entry.key}" appears twice in the file.`);
      continue;
    }
    seenKeys.add(entry.key);
    const bad = validateFormat(entry.format);
    if (bad) {
      problems.push(`Reference number "${entry.key}": ${bad}`);
      continue;
    }
    const current = formats.get(entry.key) ?? DEFAULT_SEQUENCES[entry.key]!;
    const changes = diffSnapshots({ format: current }, { format: entry.format });
    planned.push({
      item: { kind: 'numbering', name: entry.key, action: changes.length ? 'update' : 'unchanged', changes },
      run: changes.length
        ? async (t, a, ip) => {
            await setSequence(t, a, entry.key, entry.format, 'numbering.updated', ip, { imported: 1 });
          }
        : undefined,
    });
  }

  if (file.workflows.length > 0 && !feature(entitlements, 'workflows'))
    problems.push('Your plan does not include workflows, so the workflows in this file cannot be imported.');
  else {
    const seenTypes = new Set<string>();
    for (const [i, raw] of file.workflows.entries()) {
      const parsed = workflowInput.safeParse(raw);
      if (!parsed.success) {
        problems.push(`Workflow ${i + 1}: ${parsed.error.issues.map((x) => x.message).join('; ')}.`);
        continue;
      }
      const input = parsed.data;
      if (seenTypes.has(input.entityType)) {
        problems.push(`The ${input.entityType} workflow appears twice in the file.`);
        continue;
      }
      seenTypes.add(input.entityType);
      const found = workflowProblems(input);
      if (found.length > 0) {
        problems.push(...found.map((p) => `The ${input.entityType} workflow: ${p}`));
        continue;
      }
      const row = await tx.workflowDefinition.findUnique({
        where: { tenantId_entityType: { tenantId, entityType: input.entityType } },
        include: { states: true, transitions: true },
      });
      const {
        id: _id,
        version: _v,
        updatedAt: _u,
        ...current
      } = row ? present(row) : ({} as ReturnType<typeof present>);
      const changes = diffSnapshots(row ? current : undefined, input);
      planned.push({
        item: {
          kind: 'workflow',
          name: input.entityType,
          action: !row ? 'create' : changes.length ? 'update' : 'unchanged',
          changes,
        },
        run: changes.length
          ? async (t, a, ip) => {
              await saveWorkflow(t, a, input, 'workflow.saved', ip);
            }
          : undefined,
      });
    }
  }
  return { planned, problems };
}

function summarise(planned: Planned[], problems: string[]) {
  const count = (action: Action) => planned.filter((p) => p.item.action === action).length;
  return {
    items: planned.map((p) => p.item),
    problems,
    summary: {
      create: count('create'),
      update: count('update'),
      reactivate: count('reactivate'),
      unchanged: count('unchanged'),
    },
    canApply: problems.length === 0,
  };
}

/** Brings configuration in from an export file (doc 02 § Admin): see what changes first, then apply it. */
@Controller('config/import')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class ConfigImportController {
  constructor(private readonly db: PrismaService) {}

  /** What importing the file would change. Nothing is written. */
  @Post('preview')
  @HttpCode(200)
  @RequirePermission('settings.manage')
  async preview(@Body() input: unknown, @Req() req: Request) {
    const { config } = parse(body, input);
    const auth = req.auth!;
    return withTenant(this.db, auth.membership!.tenantId, async (tx) => {
      const { planned, problems } = await plan(tx, auth, config);
      return summarise(planned, problems);
    });
  }

  /** Applies the file, all or nothing. Every change is a new version, so it can be rolled back. */
  @Post()
  @HttpCode(200)
  @RequirePermission('settings.manage')
  async apply(@Body() input: unknown, @Req() req: Request) {
    const { config } = parse(body, input);
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const { planned, problems } = await plan(tx, auth, config);
      if (problems.length > 0) throw new UnprocessableEntityException({ code: 'invalid_import', problems });
      for (const p of planned) await p.run?.(tx, auth, req.ip);
      const result = summarise(planned, problems);
      await audit(
        tx,
        auth,
        { action: 'config.imported', entityType: 'config', entityId: tenantId, changes: result.summary },
        req.ip,
      );
      return result;
    });
  }
}
