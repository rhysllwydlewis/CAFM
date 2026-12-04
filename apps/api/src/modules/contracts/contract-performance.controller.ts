import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { withTenant, type Prisma, type Tx } from '@fmstead/db';
import {
  addWorkingDays,
  contractKpiSchema,
  disputeSchema,
  exclusionSchema,
  isAfter,
  localDate,
  manualValueSchema,
  mechanismSchema,
  monthlyFeeMinor,
  periodRange,
  periodSchema,
  planCredits,
  resolveDisputeSchema,
  UK_TIME_ZONE,
  updateContractKpiSchema,
  type ExclusionView,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { buildScorecard, toDeductionView, toDefinition, type StoredDetails } from './contract-performance';
import { assertOrganisationWide, missingContract, staleContract, withContractWrite } from './contract-scope';

const today = () => localDate(new Date(), UK_TIME_ZONE);
const dayOf = (value: Date) => value.toISOString().slice(0, 10);
const asDate = (value: string) => new Date(`${value}T00:00:00Z`);

const performanceInclude = { locations: { select: { locationId: true } } } satisfies Prisma.ContractInclude;

async function loadContract(tx: Tx, tenantId: string, id: string) {
  const row = await tx.contract.findFirst({ where: { tenantId, id }, include: performanceInclude });
  if (!row) throw missingContract();
  return row;
}

const missingKpi = () => new NotFoundException({ code: 'contract_kpi_not_found', message: 'KPI not found.' });
const missingDeduction = () =>
  new NotFoundException({ code: 'contract_deduction_not_found', message: 'Credit not found.' });

/** A month outside the contract's term has nothing to measure, so it can't be typed into or finalised. */
function assertInTerm(contract: { startsOn: Date; endsOn: Date | null }, period: string) {
  const { from, to } = periodRange(period);
  if (to <= dayOf(contract.startsOn) || (contract.endsOn && from > dayOf(contract.endsOn))) {
    throw new UnprocessableEntityException('That month is outside the term of the contract.');
  }
}

function parsePeriod(value: string) {
  const parsed = periodSchema.safeParse(value);
  if (!parsed.success) throw new UnprocessableEntityException('Use a month in the form 2026-10.');
  return parsed.data;
}

/** KPIs, monthly scorecards, exclusions and the credits a missed KPI can cost, for a contract. */
@Controller('contracts/:id')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('contracts')
export class ContractPerformanceController {
  constructor(private readonly db: PrismaService) {}

  @Get('kpis')
  @RequirePermission('contracts.read')
  kpis(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const auth = req.auth!;
    assertOrganisationWide(auth);
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      await loadContract(tx, tenantId, id);
      const rows = await tx.contractKpi.findMany({
        where: { tenantId, contractId: id },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map(toDefinition);
    });
  }

  @Post('kpis')
  @RequirePermission('contracts.manage')
  addKpi(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(contractKpiSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const contract = await loadContract(tx, tenantId, id);
      this.assertOpen(contract.status);
      const count = await tx.contractKpi.count({ where: { tenantId, contractId: id } });
      if (count >= 40) throw new ConflictException('A contract can have up to 40 KPIs.');
      const last = await tx.contractKpi.aggregate({ where: { tenantId, contractId: id }, _max: { position: true } });
      const row = await tx.contractKpi.create({
        data: {
          tenantId,
          contractId: id,
          name: input.name,
          measure: input.measure,
          config: input.config,
          target: input.target,
          comparison: input.comparison,
          unit: input.unit,
          creditBps: input.creditBps ?? null,
          deducts: input.deducts,
          position: (last._max.position ?? -1) + 1,
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'contract.kpi_add',
          entityType: 'contract',
          entityId: id,
          changes: { kpiId: row.id, name: input.name, measure: input.measure, target: input.target },
        },
        req.ip,
      );
      return toDefinition(row);
    });
  }

  @Put('kpis/:kpiId')
  @RequirePermission('contracts.manage')
  changeKpi(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kpiId', ParseUUIDPipe) kpiId: string,
    @Body() body: unknown,
  ) {
    const input = parse(updateContractKpiSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      this.assertOpen((await loadContract(tx, tenantId, id)).status);
      const before = await tx.contractKpi.findFirst({ where: { tenantId, contractId: id, id: kpiId } });
      if (!before) throw missingKpi();
      // What a finalised month measured can't be rewritten by changing the KPI afterwards.
      if (before.measure !== input.measure && (await tx.contractKpiResult.count({ where: { tenantId, kpiId } })) > 0) {
        throw new UnprocessableEntityException(
          'A KPI that has results can’t change what it measures. Retire it and add another.',
        );
      }
      const row = await tx.contractKpi.update({
        where: { id: kpiId },
        data: {
          name: input.name,
          measure: input.measure,
          config: input.config,
          target: input.target,
          comparison: input.comparison,
          unit: input.unit,
          creditBps: input.creditBps ?? null,
          deducts: input.deducts,
          active: input.active,
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'contract.kpi_change',
          entityType: 'contract',
          entityId: id,
          changes: {
            kpiId,
            before: { target: Number(before.target), active: before.active, creditBps: before.creditBps },
            after: { target: input.target, active: input.active, creditBps: input.creditBps ?? null },
          },
        },
        req.ip,
      );
      return toDefinition(row);
    });
  }

  /** Sets the credit for each missed KPI, the monthly cap and how long a credit can be disputed for. */
  @Put('mechanism')
  @RequirePermission('contracts.manage')
  mechanism(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(mechanismSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await loadContract(tx, tenantId, id);
      this.assertOpen(before.status);
      if (before.version !== input.version) throw staleContract();
      const row = await tx.contract.update({
        where: { id },
        data: {
          creditBps: input.creditBps,
          capBps: input.capBps,
          disputeDays: input.disputeDays,
          exclusionsNote: input.exclusionsNote ?? null,
          version: { increment: 1 },
        },
        select: { creditBps: true, capBps: true, disputeDays: true, exclusionsNote: true, version: true },
      });
      await audit(
        tx,
        auth,
        {
          action: 'contract.mechanism',
          entityType: 'contract',
          entityId: id,
          changes: {
            before: { creditBps: before.creditBps, capBps: before.capBps, disputeDays: before.disputeDays },
            after: { creditBps: input.creditBps, capBps: input.capBps, disputeDays: input.disputeDays },
          },
        },
        req.ip,
      );
      return row;
    });
  }

  @Get('exclusions')
  @RequirePermission('contracts.read')
  exclusions(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const auth = req.auth!;
    assertOrganisationWide(auth);
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx): Promise<ExclusionView[]> => {
      await loadContract(tx, tenantId, id);
      const rows = await tx.contractExclusion.findMany({
        where: { tenantId, contractId: id },
        include: { workOrder: { select: { id: true, number: true, title: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      });
      return rows.map((row) => ({
        id: row.id,
        kind: row.kind as ExclusionView['kind'],
        reason: row.reason,
        workOrder: row.workOrder,
        startsOn: row.startsOn ? dayOf(row.startsOn) : null,
        endsOn: row.endsOn ? dayOf(row.endsOn) : null,
        createdAt: row.createdAt.toISOString(),
      }));
    });
  }

  @Post('exclusions')
  @RequirePermission('contracts.manage')
  addExclusion(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(exclusionSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      this.assertOpen((await loadContract(tx, tenantId, id)).status);
      if ('workOrderId' in input) {
        const job = await tx.workOrder.findFirst({ where: { tenantId, id: input.workOrderId }, select: { id: true } });
        if (!job) throw new UnprocessableEntityException('Choose a job in this organisation.');
      }
      if ((await tx.contractExclusion.count({ where: { tenantId, contractId: id } })) >= 500) {
        throw new ConflictException('A contract can have up to 500 exclusions.');
      }
      const row = await tx.contractExclusion.create({
        data: {
          tenantId,
          contractId: id,
          kind: input.kind,
          reason: input.reason,
          ...('workOrderId' in input
            ? { workOrderId: input.workOrderId }
            : { startsOn: asDate(input.startsOn), endsOn: asDate(input.endsOn) }),
          createdById: auth.membership!.id,
        },
        select: { id: true },
      });
      await audit(
        tx,
        auth,
        {
          action: 'contract.exclusion_add',
          entityType: 'contract',
          entityId: id,
          changes: { exclusionId: row.id, kind: input.kind, reason: input.reason },
        },
        req.ip,
      );
      return { id: row.id };
    });
  }

  @Delete('exclusions/:exclusionId')
  @RequirePermission('contracts.manage')
  removeExclusion(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('exclusionId', ParseUUIDPipe) exclusionId: string,
  ) {
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      this.assertOpen((await loadContract(tx, tenantId, id)).status);
      const row = await tx.contractExclusion.findFirst({ where: { tenantId, contractId: id, id: exclusionId } });
      if (!row) throw new NotFoundException({ code: 'contract_exclusion_not_found', message: 'Exclusion not found.' });
      // A month that has been finalised was measured without it, so it can't be taken back out.
      const finalised = await tx.contractScorecard.count({ where: { tenantId, contractId: id } });
      if (finalised > 0) {
        throw new UnprocessableEntityException('Exclusions can’t be removed once a month has been finalised.');
      }
      await tx.contractExclusion.delete({ where: { id: exclusionId } });
      await audit(
        tx,
        auth,
        { action: 'contract.exclusion_remove', entityType: 'contract', entityId: id, changes: { exclusionId } },
        req.ip,
      );
      return { ok: true };
    });
  }

  @Get('scorecards/:period')
  @RequirePermission('contracts.read')
  scorecard(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Param('period') rawPeriod: string) {
    const auth = req.auth!;
    assertOrganisationWide(auth);
    const period = parsePeriod(rawPeriod);
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const contract = await tx.contract.findFirst({
        where: { tenantId, id },
        include: performanceInclude,
      });
      if (!contract) throw missingContract();
      return buildScorecard(tx, contract, period);
    });
  }

  /** Types in a month's figure for a KPI that is not worked out from the jobs. */
  @Put('scorecards/:period/kpis/:kpiId')
  @RequirePermission('contracts.manage')
  manual(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('period') rawPeriod: string,
    @Param('kpiId', ParseUUIDPipe) kpiId: string,
    @Body() body: unknown,
  ) {
    const period = parsePeriod(rawPeriod);
    const input = parse(manualValueSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      // Typing in a figure records what was measured, so it is still allowed once the contract has been terminated:
      // the month it ended in may still need finalising.
      const contract = await loadContract(tx, tenantId, id);
      assertInTerm(contract, period);
      const kpi = await tx.contractKpi.findFirst({ where: { tenantId, contractId: id, id: kpiId, active: true } });
      if (!kpi) throw missingKpi();
      if (kpi.measure !== 'manual') {
        throw new UnprocessableEntityException('This KPI is worked out from the jobs, so it can’t be typed in.');
      }
      if (isAfter(periodRange(period).from, today())) {
        throw new UnprocessableEntityException('That month has not started.');
      }
      // Serialise two finalisations of the same month, so the second gets the 409 below rather than a unique-key error.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${id}:${period}`}, 0))`;
      if (
        await tx.contractScorecard.findFirst({ where: { tenantId, contractId: id, period: asDate(`${period}-01`) } })
      ) {
        throw new UnprocessableEntityException('That month has been finalised, so its figures can’t be changed.');
      }
      if (kpi.unit === 'percent' && input.value > 100) {
        throw new UnprocessableEntityException('A percentage can’t be over 100.');
      }
      await tx.contractKpiResult.upsert({
        where: { tenantId_kpiId_period: { tenantId, kpiId, period: asDate(`${period}-01`) } },
        create: {
          tenantId,
          contractId: id,
          kpiId,
          period: asDate(`${period}-01`),
          actual: input.value,
          source: 'manual',
          note: input.note ?? null,
          createdById: auth.membership!.id,
        },
        update: { actual: input.value, note: input.note ?? null },
      });
      await audit(
        tx,
        auth,
        {
          action: 'contract.kpi_value',
          entityType: 'contract',
          entityId: id,
          changes: { kpiId, period, value: input.value },
        },
        req.ip,
      );
      return buildScorecard(tx, { ...contract, number: '' }, period);
    });
  }

  /**
   * Finalises a month that has ended: its results are kept with the jobs behind them, and a credit is proposed for
   * each missed KPI that can cost one, within the month's cap.
   */
  @Post('scorecards/:period/finalise')
  @RequirePermission('contracts.manage')
  finalise(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Param('period') rawPeriod: string) {
    const period = parsePeriod(rawPeriod);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const contract = await loadContract(tx, tenantId, id);
      if (contract.status === 'draft') throw new UnprocessableEntityException('Activate the contract first.');
      assertInTerm(contract, period);
      const day = today();
      if (isAfter(periodRange(period).to, day)) {
        throw new UnprocessableEntityException('A month can only be finalised once it has ended.');
      }
      if (
        await tx.contractScorecard.findFirst({ where: { tenantId, contractId: id, period: asDate(`${period}-01`) } })
      ) {
        throw new ConflictException('That month has already been finalised.');
      }
      const live = await buildScorecard(tx, { ...contract, number: '' }, period);
      if (live.results.length === 0) throw new UnprocessableEntityException('Add KPIs before finalising a month.');
      if (live.pendingVisits > 0) {
        throw new UnprocessableEntityException(
          `${live.pendingVisits} planned ${live.pendingVisits === 1 ? 'visit is' : 'visits are'} still inside the grace period, so the month can’t be finalised yet.`,
        );
      }
      const unmeasuredManual = live.results.filter((result) => result.measure === 'manual' && result.actual === null);
      if (unmeasuredManual.length) {
        throw new UnprocessableEntityException(
          `Type in the figure for ${unmeasuredManual.map((result) => result.name).join(', ')} first.`,
        );
      }
      const fee = monthlyFeeMinor(contract.annualValueMinor);
      const kpiRows = await tx.contractKpi.findMany({
        where: { tenantId, id: { in: live.results.map((r) => r.kpiId) } },
      });
      const plan = planCredits(
        live.results.map((result) => ({
          kpiId: result.kpiId,
          failed: result.met === false,
          deducts: result.deducts,
          creditBps: kpiRows.find((kpi) => kpi.id === result.kpiId)?.creditBps ?? null,
        })),
        contract.creditBps,
        contract.capBps,
        fee,
      );
      const scorecard = await tx.contractScorecard.create({
        data: {
          tenantId,
          contractId: id,
          period: asDate(`${period}-01`),
          finalisedById: auth.membership!.id,
          monthlyFeeMinor: fee,
          capMinor: plan.capMinor,
          currency: contract.currency,
        },
      });
      for (const result of live.results) {
        const data = {
          actual: result.actual,
          numerator: result.numerator,
          denominator: result.denominator,
          met: result.met,
          details: {
            failures: result.failures,
            excluded: result.excluded,
            kpi: {
              name: result.name,
              measure: result.measure,
              unit: result.unit,
              comparison: result.comparison,
              target: result.target,
              deducts: result.deducts,
            },
          } satisfies StoredDetails as unknown as Prisma.InputJsonValue,
        };
        await tx.contractKpiResult.upsert({
          where: { tenantId_kpiId_period: { tenantId, kpiId: result.kpiId, period: asDate(`${period}-01`) } },
          create: {
            tenantId,
            contractId: id,
            kpiId: result.kpiId,
            period: asDate(`${period}-01`),
            source: result.source,
            note: result.note,
            createdById: auth.membership!.id,
            ...data,
          },
          update: data,
        });
      }
      const disputeUntil = addWorkingDays(day, contract.disputeDays);
      for (const item of plan.items) {
        const result = live.results.find((r) => r.kpiId === item.kpiId)!;
        const unit = result.unit === 'percent' ? '%' : '';
        await tx.contractDeduction.create({
          data: {
            tenantId,
            contractId: id,
            scorecardId: scorecard.id,
            kpiId: item.kpiId,
            period: asDate(`${period}-01`),
            amountMinor: item.amountMinor,
            reason:
              `${result.name}: ${result.actual}${unit} against a target of ${result.target}${unit}` +
              `${result.denominator ? ` (${result.numerator ?? '—'} of ${result.denominator})` : ''}. ` +
              `A credit of ${item.bps / 100}% of the month’s fee${item.capped ? ', cut to the most the month can carry' : ''}.`,
            disputeUntil: asDate(disputeUntil),
          },
        });
      }
      await audit(
        tx,
        auth,
        {
          action: 'contract.scorecard_finalise',
          entityType: 'contract',
          entityId: id,
          changes: { period, kpis: live.results.length, credits: plan.items.length, totalMinor: plan.totalMinor },
        },
        req.ip,
      );
      return buildScorecard(tx, { ...contract, number: '' }, period);
    });
  }

  @Get('deductions')
  @RequirePermission('contracts.read')
  deductions(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const auth = req.auth!;
    assertOrganisationWide(auth);
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      await loadContract(tx, tenantId, id);
      const rows = await tx.contractDeduction.findMany({
        where: { tenantId, contractId: id },
        include: { kpi: { select: { name: true } } },
        orderBy: [{ period: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
        take: 500,
      });
      const day = today();
      return rows.map((row) => toDeductionView(row, row.kpi.name, day));
    });
  }

  /** Accepts a credit as it stands. */
  @Post('deductions/:deductionId/agree')
  @RequirePermission('contracts.manage')
  agree(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('deductionId', ParseUUIDPipe) deductionId: string,
  ) {
    return this.moveDeduction(req, id, deductionId, async (tx, row) => {
      if (row.status !== 'proposed') throw new UnprocessableEntityException('Only a proposed credit can be agreed.');
      return {
        data: { status: 'agreed', finalAmountMinor: row.amountMinor },
        action: 'contract.deduction_agree',
        changes: { amountMinor: row.amountMinor },
      };
    });
  }

  /** Disputes a credit, with the reason, within the window the contract allows. */
  @Post('deductions/:deductionId/dispute')
  @RequirePermission('contracts.manage')
  dispute(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('deductionId', ParseUUIDPipe) deductionId: string,
    @Body() body: unknown,
  ) {
    const input = parse(disputeSchema, body);
    return this.moveDeduction(req, id, deductionId, async (tx, row, auth) => {
      if (row.status !== 'proposed') throw new UnprocessableEntityException('Only a proposed credit can be disputed.');
      if (isAfter(today(), dayOf(row.disputeUntil))) {
        throw new UnprocessableEntityException(`The time to dispute this credit ended on ${dayOf(row.disputeUntil)}.`);
      }
      return {
        data: {
          status: 'disputed',
          disputeNote: input.note,
          disputedAt: new Date(),
          disputedById: auth.membership!.id,
        },
        action: 'contract.deduction_dispute',
        changes: { note: input.note },
      };
    });
  }

  /** Settles a disputed credit: it stands, is waived, or is reduced to an amount. */
  @Post('deductions/:deductionId/resolve')
  @RequirePermission('contracts.manage')
  resolve(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('deductionId', ParseUUIDPipe) deductionId: string,
    @Body() body: unknown,
  ) {
    const input = parse(resolveDisputeSchema, body);
    return this.moveDeduction(req, id, deductionId, async (tx, row, auth) => {
      if (row.status !== 'disputed') throw new UnprocessableEntityException('Only a disputed credit can be resolved.');
      if (input.outcome === 'reduced' && input.amountMinor! >= row.amountMinor) {
        throw new UnprocessableEntityException('A reduced credit has to be less than the one proposed.');
      }
      const final = input.outcome === 'upheld' ? row.amountMinor : input.outcome === 'waived' ? 0 : input.amountMinor!;
      return {
        data: {
          status: input.outcome,
          finalAmountMinor: final,
          resolutionNote: input.note,
          resolvedAt: new Date(),
          resolvedById: auth.membership!.id,
        },
        action: 'contract.deduction_resolve',
        changes: { outcome: input.outcome, finalAmountMinor: final, note: input.note },
      };
    });
  }

  private moveDeduction(
    req: Request,
    id: string,
    deductionId: string,
    decide: (
      tx: Tx,
      row: NonNullable<Awaited<ReturnType<Tx['contractDeduction']['findFirst']>>>,
      auth: Parameters<Parameters<typeof withContractWrite>[3]>[1],
    ) => Promise<{ data: Prisma.ContractDeductionUpdateInput; action: string; changes: Record<string, unknown> }>,
  ) {
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      await loadContract(tx, tenantId, id);
      const row = await tx.contractDeduction.findFirst({ where: { tenantId, contractId: id, id: deductionId } });
      if (!row) throw missingDeduction();
      const { data, action, changes } = await decide(tx, row, auth);
      // Guarded on the status the decision was made from, so two people acting at once can't both succeed.
      const moved = await tx.contractDeduction.updateMany({
        where: { id: deductionId, tenantId, status: row.status },
        data: data as Prisma.ContractDeductionUpdateManyMutationInput,
      });
      if (moved.count === 0) throw new ConflictException('That credit has just been changed. Reload and try again.');
      const next = await tx.contractDeduction.findFirstOrThrow({
        where: { id: deductionId, tenantId },
        include: { kpi: { select: { name: true } } },
      });
      await audit(
        tx,
        auth,
        { action, entityType: 'contract', entityId: id, changes: { deductionId, ...changes } },
        req.ip,
      );
      return toDeductionView(next, next.kpi.name, today());
    });
  }

  private assertOpen(status: string) {
    if (status === 'terminated') throw new UnprocessableEntityException('A terminated contract can’t be changed.');
  }
}
