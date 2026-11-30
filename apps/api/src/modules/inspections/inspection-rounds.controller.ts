import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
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
import { withTenant, type Prisma, type Tx } from '@fmstead/db';
import {
  completeRoundRunSchema,
  createInspectionRoundSchema,
  roundScanSchema,
  ROUND_RUN_STATUSES,
  startRoundRunSchema,
  updateInspectionRoundSchema,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { dataScope, visibleMembers } from '../../core/data-scope';
import type { AuthContext } from '../../core/session';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { locationScope } from '../locations/location-tree';
import { memberLabel, toRound, toRun, type RunSnapshot } from './inspections-records';
import { canPerform, staleRecord, visibleLocation, withInspectionWrite } from './inspections-scope';

type CheckpointInput = {
  id?: string;
  label: string;
  instructions?: string;
  locationId?: string;
  assetId?: string;
  required: boolean;
};

const roundInclude = { location: { select: { name: true } }, assignee: memberLabel } as const;
const runInclude = { location: { select: { name: true } }, startedBy: memberLabel } as const;

/** A run is visible when its place is. Someone limited to their own records sees only the rounds they walked. */
function runScope(auth: AuthContext): Prisma.InspectionRoundRunWhereInput {
  return {
    tenantId: auth.membership!.tenantId,
    location: locationScope(auth),
    ...(dataScope(auth) === 'all' ? {} : { startedBy: visibleMembers(auth) }),
  };
}

const roundNotFound = () =>
  new NotFoundException({ code: 'inspection_round_not_found', message: 'Building round not found.' });
const runNotFound = () => new NotFoundException({ code: 'round_run_not_found', message: 'Round walk not found.' });
const newCode = () => randomBytes(18).toString('base64url');

/**
 * Building rounds: routes of checkpoints that are walked on a routine, each stop proved by scanning its QR code or
 * NFC tag. The fixed `runs` paths come before the ones that take a round's id.
 */
@Controller('inspections/rounds')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('compliance')
export class InspectionRoundsController {
  constructor(private readonly db: PrismaService) {}

  @Get('runs')
  @RequirePermission('inspections.read')
  listRuns(
    @Req() req: Request,
    @Query('status') status?: string,
    @Query('mine') mine?: string,
    @Query('roundId') roundId?: string,
  ) {
    const auth = req.auth!;
    const { tenantId, id: memberId } = auth.membership!;
    if (status && !(ROUND_RUN_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException('Unknown status.');
    }
    if (roundId && !/^[0-9a-f-]{36}$/i.test(roundId)) throw new BadRequestException('Unknown round.');
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.inspectionRoundRun.findMany({
        where: {
          ...runScope(auth),
          ...(status ? { status } : {}),
          ...(roundId ? { roundId } : {}),
          ...(mine === '1' ? { startedById: memberId } : {}),
        },
        include: { ...runInclude, scans: true },
        orderBy: [{ startedAt: 'desc' }, { id: 'asc' }],
        take: 200,
      });
      return rows.map((row) => toRun(row, row.scans));
    });
  }

  @Get('runs/:runId')
  @RequirePermission('inspections.read')
  getRun(@Req() req: Request, @Param('runId', ParseUUIDPipe) runId: string) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const row = await tx.inspectionRoundRun.findFirst({
        where: { ...runScope(auth), id: runId },
        include: { ...runInclude, scans: { orderBy: { scannedAt: 'asc' } } },
      });
      if (!row) throw runNotFound();
      return toRun(row, row.scans);
    });
  }

  /** Records a scan. Scanning the same checkpoint again in a walk changes nothing and returns the walk as it is. */
  @Post('runs/:runId/scans')
  @RequirePermission('inspections.perform')
  scan(@Req() req: Request, @Param('runId', ParseUUIDPipe) runId: string, @Body() body: unknown) {
    const input = parse(roundScanSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.perform', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const run = await this.walkable(tx, auth, runId);
      const stops = run.checkpoints as unknown as RunSnapshot[];
      const checkpoint = await tx.roundCheckpoint.findFirst({
        where:
          input.method === 'manual'
            ? { tenantId, id: input.checkpointId!, roundId: run.roundId }
            : { tenantId, code: input.code! },
      });
      if (!checkpoint) {
        throw new NotFoundException({ code: 'checkpoint_not_found', message: 'That checkpoint was not found.' });
      }
      if (checkpoint.roundId !== run.roundId || !stops.some((s) => s.id === checkpoint.id)) {
        throw new UnprocessableEntityException({
          code: 'checkpoint_not_on_round',
          message: 'That checkpoint is not on this round.',
        });
      }
      // `skipDuplicates` makes two scans of one stop at the same moment safe: the second adds nothing.
      const { count } = await tx.roundScan.createMany({
        skipDuplicates: true,
        data: [
          {
            tenantId,
            runId,
            checkpointId: checkpoint.id,
            method: input.method,
            outcome: input.outcome,
            note: input.note ?? null,
            scannedById: auth.membership!.id,
          },
        ],
      });
      // A repeat changes nothing, except that a problem found after a clean scan is never lost: it raises the issue.
      const raised =
        !count &&
        input.outcome === 'issue' &&
        (
          await tx.roundScan.updateMany({
            where: { tenantId, runId, checkpointId: checkpoint.id, outcome: 'ok' },
            data: { outcome: 'issue', note: input.note ?? null },
          })
        ).count > 0;
      if (count || raised) {
        // Scans are many; only the ones that need a second look are put in the audit log.
        if (input.outcome === 'issue' || input.method === 'manual') {
          await audit(
            tx,
            auth,
            {
              action: 'round_run.scan_flagged',
              entityType: 'inspection_round_run',
              entityId: runId,
              changes: { checkpoint: checkpoint.label, method: input.method, outcome: input.outcome },
            },
            req.ip,
          );
        }
      }
      return this.read(tx, auth, runId);
    });
  }

  @Post('runs/:runId/complete')
  @RequirePermission('inspections.perform')
  completeRun(@Req() req: Request, @Param('runId', ParseUUIDPipe) runId: string, @Body() body: unknown) {
    const input = parse(completeRoundRunSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.perform', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const run = await this.walkable(tx, auth, runId, input.version);
      const scanned = new Set(
        (await tx.roundScan.findMany({ where: { tenantId, runId }, select: { checkpointId: true } })).map(
          (s) => s.checkpointId,
        ),
      );
      const missing = (run.checkpoints as unknown as RunSnapshot[]).filter((s) => s.required && !scanned.has(s.id));
      if (missing.length) {
        throw new UnprocessableEntityException({
          code: 'round_incomplete',
          message: 'Scan every required checkpoint before finishing the round.',
          missing: missing.map((s) => ({ id: s.id, label: s.label })),
        });
      }
      await tx.inspectionRoundRun.update({
        where: { id: runId },
        data: { status: 'completed', endedAt: new Date(), endedNote: input.note ?? null, version: { increment: 1 } },
      });
      await audit(
        tx,
        auth,
        {
          action: 'round_run.complete',
          entityType: 'inspection_round_run',
          entityId: runId,
          changes: { round: run.roundName, scanned: scanned.size },
        },
        req.ip,
      );
      return this.read(tx, auth, runId);
    });
  }

  /** Stops a walk that will not be finished. The scans made stay on record. */
  @Post('runs/:runId/abandon')
  @RequirePermission('inspections.perform')
  abandonRun(@Req() req: Request, @Param('runId', ParseUUIDPipe) runId: string, @Body() body: unknown) {
    const input = parse(completeRoundRunSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.perform', async (tx, auth) => {
      const run = await this.walkable(tx, auth, runId, input.version);
      await tx.inspectionRoundRun.update({
        where: { id: runId },
        data: { status: 'abandoned', endedAt: new Date(), endedNote: input.note ?? null, version: { increment: 1 } },
      });
      await audit(
        tx,
        auth,
        {
          action: 'round_run.abandon',
          entityType: 'inspection_round_run',
          entityId: runId,
          changes: { round: run.roundName },
        },
        req.ip,
      );
      return this.read(tx, auth, runId);
    });
  }

  /** The people a round can be given to: active members whose role lets them walk a round. */
  @Get('assignees')
  @RequirePermission('inspections.manage')
  assignees(@Req() req: Request): Promise<{ id: string; name: string }[]> {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const roles = await tx.role.findMany({
        where: { tenantId, permissions: { has: 'inspections.perform' } },
        select: { key: true },
      });
      const members = await tx.membership.findMany({
        where: { tenantId, status: 'active', role: { in: roles.map(({ key }) => key) } },
        select: { id: true, account: { select: { name: true } } },
        orderBy: [{ account: { name: 'asc' } }, { id: 'asc' }],
        take: 200,
      });
      return members.map(({ id, account }) => ({ id, name: account.name }));
    });
  }

  @Get()
  @RequirePermission('inspections.read')
  list(@Req() req: Request) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.inspectionRound.findMany({
        where: { tenantId, location: locationScope(auth) },
        include: {
          ...roundInclude,
          _count: { select: { checkpoints: { where: { active: true } } } },
          runs: { where: { status: 'completed' }, orderBy: { endedAt: 'desc' }, take: 1, select: { endedAt: true } },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: 500,
      });
      return rows.map((row) =>
        toRound(row, { checkpointCount: row._count.checkpoints, lastWalkedAt: row.runs[0]?.endedAt ?? null }),
      );
    });
  }

  @Get(':id')
  @RequirePermission('inspections.read')
  get(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    const manager = !!auth.access?.permissions.has('inspections.manage');
    return withTenant(this.db, tenantId, async (tx) => {
      const row = await tx.inspectionRound.findFirst({
        where: { tenantId, id, location: locationScope(auth) },
        include: {
          ...roundInclude,
          // People who only walk rounds see the live stops; managers also see the retired ones.
          checkpoints: { where: manager ? {} : { active: true }, orderBy: [{ position: 'asc' }, { id: 'asc' }] },
          runs: { where: { status: 'completed' }, orderBy: { endedAt: 'desc' }, take: 1, select: { endedAt: true } },
        },
      });
      if (!row) throw roundNotFound();
      return toRound(
        row,
        {
          checkpointCount: row.checkpoints.filter((c) => c.active).length,
          lastWalkedAt: row.runs[0]?.endedAt ?? null,
        },
        row.checkpoints,
        manager,
      );
    });
  }

  @Post()
  @RequirePermission('inspections.manage')
  create(@Req() req: Request, @Body() body: unknown) {
    const input = parse(createInspectionRoundSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      await this.check(tx, auth, input, input.checkpoints);
      const made = await tx.inspectionRound
        .create({
          data: {
            tenantId,
            name: input.name,
            description: input.description ?? null,
            locationId: input.locationId,
            assigneeId: input.assigneeId ?? null,
            createdById: auth.membership!.id,
          },
        })
        .catch(nameTaken);
      await tx.roundCheckpoint.createMany({
        data: input.checkpoints.map((c, position) => ({
          tenantId,
          roundId: made.id,
          label: c.label,
          instructions: c.instructions ?? null,
          locationId: c.locationId ?? null,
          assetId: c.assetId ?? null,
          required: c.required,
          code: newCode(),
          position,
        })),
      });
      const row = await tx.inspectionRound.findFirstOrThrow({
        where: { tenantId, id: made.id },
        include: { ...roundInclude, checkpoints: { orderBy: { position: 'asc' } } },
      });
      await audit(
        tx,
        auth,
        {
          action: 'inspection_round.create',
          entityType: 'inspection_round',
          entityId: row.id,
          changes: { name: row.name, locationId: row.locationId, checkpoints: row.checkpoints.length },
        },
        req.ip,
      );
      return toRound(row, { checkpointCount: row.checkpoints.length, lastWalkedAt: null }, row.checkpoints, true);
    });
  }

  /**
   * Edits a round and its stops. A stop that keeps its id keeps its code, so its printed label still works. A stop
   * left out is retired (its past scans stay), and a stop without an id is new.
   */
  @Put(':id')
  @RequirePermission('inspections.manage')
  update(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(updateInspectionRoundSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const before = await tx.inspectionRound.findFirst({
        where: { tenantId, id, location: locationScope(auth) },
        include: { checkpoints: true },
      });
      if (!before) throw roundNotFound();
      if (before.version !== input.version) throw staleRecord('round');
      const known = new Set(before.checkpoints.map((c) => c.id));
      const ids = input.checkpoints.flatMap((c) => (c.id ? [c.id] : []));
      if (ids.some((c) => !known.has(c)) || new Set(ids).size !== ids.length) {
        throw new UnprocessableEntityException('A checkpoint listed is not on this round, or is listed twice.');
      }
      await this.check(tx, auth, input, input.checkpoints);
      const kept = new Set(ids);
      const retired = before.checkpoints.filter((c) => c.active && !kept.has(c.id)).map((c) => c.id);
      if (retired.length) {
        await tx.roundCheckpoint.updateMany({ where: { tenantId, id: { in: retired } }, data: { active: false } });
      }
      for (const [position, c] of input.checkpoints.entries()) {
        const data = {
          label: c.label,
          instructions: c.instructions ?? null,
          locationId: c.locationId ?? null,
          assetId: c.assetId ?? null,
          required: c.required,
          position,
          active: true,
        };
        if (c.id) await tx.roundCheckpoint.update({ where: { id: c.id }, data });
        else await tx.roundCheckpoint.create({ data: { tenantId, roundId: id, code: newCode(), ...data } });
      }
      const row = await tx.inspectionRound
        .update({
          where: { id },
          data: {
            name: input.name,
            description: input.description ?? null,
            locationId: input.locationId,
            assigneeId: input.assigneeId ?? null,
            active: input.active,
            version: { increment: 1 },
          },
          include: {
            ...roundInclude,
            checkpoints: { orderBy: [{ active: 'desc' }, { position: 'asc' }] },
            runs: { where: { status: 'completed' }, orderBy: { endedAt: 'desc' }, take: 1, select: { endedAt: true } },
          },
        })
        .catch(nameTaken);
      await audit(
        tx,
        auth,
        {
          action: 'inspection_round.update',
          entityType: 'inspection_round',
          entityId: id,
          changes: {
            name: row.name,
            active: row.active,
            retiredCheckpoints: retired.length,
            before: { name: before.name, active: before.active },
          },
        },
        req.ip,
      );
      return toRound(
        row,
        {
          checkpointCount: row.checkpoints.filter((c) => c.active).length,
          lastWalkedAt: row.runs[0]?.endedAt ?? null,
        },
        row.checkpoints,
        true,
      );
    });
  }

  /** Starts a walk. If this person already has one open on the round it is returned instead, so a retry is safe. */
  @Post(':id/runs')
  @RequirePermission('inspections.perform')
  start(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    parse(startRoundRunSchema, body ?? {});
    return withInspectionWrite(this.db, req.auth!, 'inspections.perform', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const memberId = auth.membership!.id;
      const round = await tx.inspectionRound.findFirst({
        where: { tenantId, id, active: true, location: locationScope(auth) },
        include: { checkpoints: { where: { active: true }, orderBy: [{ position: 'asc' }, { id: 'asc' }] } },
      });
      if (!round) throw roundNotFound();
      const manager = auth.access?.permissions.has('inspections.manage');
      if (!manager && round.assigneeId && round.assigneeId !== memberId) throw roundNotFound();
      const open = await tx.inspectionRoundRun.findFirst({
        where: { tenantId, roundId: id, startedById: memberId, status: 'in_progress' },
        select: { id: true },
      });
      if (open) return this.read(tx, auth, open.id);
      if (!round.checkpoints.length) {
        throw new UnprocessableEntityException('This round has no checkpoints to walk.');
      }
      const snapshot: RunSnapshot[] = round.checkpoints.map((c, position) => ({
        id: c.id,
        label: c.label,
        required: c.required,
        position,
      }));
      const run = await tx.inspectionRoundRun.create({
        data: {
          tenantId,
          roundId: id,
          roundName: round.name,
          locationId: round.locationId,
          checkpoints: snapshot,
          startedById: memberId,
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'round_run.start',
          entityType: 'inspection_round_run',
          entityId: run.id,
          changes: { round: round.name, checkpoints: snapshot.length },
        },
        req.ip,
      );
      return this.read(tx, auth, run.id);
    });
  }

  /** A walk this person can work on: in their places, still open, at the version they saw, and walked by them. */
  private async walkable(tx: Tx, auth: AuthContext, runId: string, version?: number) {
    const run = await tx.inspectionRoundRun.findFirst({ where: { ...runScope(auth), id: runId } });
    if (!run) throw runNotFound();
    if (!auth.access?.permissions.has('inspections.manage') && run.startedById !== auth.membership!.id) {
      throw runNotFound();
    }
    if (version !== undefined && run.version !== version) throw staleRecord('walk');
    if (run.status !== 'in_progress') throw new UnprocessableEntityException(`This walk is ${run.status}.`);
    return run;
  }

  private async read(tx: Tx, auth: AuthContext, runId: string) {
    const row = await tx.inspectionRoundRun.findFirstOrThrow({
      where: { ...runScope(auth), id: runId },
      include: { ...runInclude, scans: { orderBy: { scannedAt: 'asc' } } },
    });
    return toRun(row, row.scans);
  }

  /** The place, the person and every stop's place and asset must be usable. */
  private async check(
    tx: Tx,
    auth: AuthContext,
    input: { locationId: string; assigneeId?: string },
    stops: CheckpointInput[],
  ) {
    const tenantId = auth.membership!.tenantId;
    await visibleLocation(tx, auth, input.locationId);
    if (input.assigneeId && !(await canPerform(tx, tenantId, input.assigneeId))) {
      throw new UnprocessableEntityException('That person cannot carry out inspections.');
    }
    for (const stop of stops) {
      if (stop.locationId) await visibleLocation(tx, auth, stop.locationId);
      if (stop.assetId) {
        const asset = await tx.asset.findFirst({
          where: { tenantId, id: stop.assetId, location: locationScope(auth) },
          select: { id: true },
        });
        if (!asset) throw new UnprocessableEntityException('A checkpoint asset was not found.');
      }
    }
  }
}

function nameTaken(error: unknown): never {
  if ((error as { code?: string }).code === 'P2002') {
    throw new ConflictException('A building round with that name already exists.');
  }
  throw error;
}
