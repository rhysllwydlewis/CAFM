import type { Prisma, Tx } from '@fmstead/db';
import {
  documentProblems,
  localDate,
  rankContractors,
  REPEAT_VISIT_DAYS,
  scoreContractor,
  SCORECARD_MONTHS,
  UK_TIME_ZONE,
  type ContractorRanking,
  type ContractorScorecard,
  type ScorecardFacts,
} from '@fmstead/shared';

/** A busy year is read whole up to this many jobs for the companies asked about. */
const MAX_JOBS = 20000;
const DAY_MS = 86_400_000;
const dayOf = (value: Date) => value.toISOString().slice(0, 10);

/**
 * Works out the scorecards of some contractor companies over the last twelve months. `scope` limits which jobs are
 * counted (the sites the person may see); null means they may see no jobs, so the job-based figures are empty and
 * only the compliance figure is given. Nothing is stored: a scorecard is always worked out from the records.
 */
export async function scorecards(
  tx: Tx,
  tenantId: string,
  ids: string[],
  scope: Prisma.WorkOrderWhereInput | null,
  now = new Date(),
): Promise<Map<string, ContractorScorecard>> {
  const result = new Map<string, ContractorScorecard>();
  if (ids.length === 0) return result;
  const from = new Date(now);
  from.setUTCMonth(from.getUTCMonth() - SCORECARD_MONTHS);
  const window = { from: localDate(from, UK_TIME_ZONE), to: localDate(now, UK_TIME_ZONE) };
  const today = window.to;
  const facts = new Map<string, ScorecardFacts>(
    ids.map((id) => [
      id,
      { attendance: [], firstTimeFix: [], quotes: [], ratings: [], compliance: { required: 0, current: 0 }, jobs: 0 },
    ]),
  );

  const companies = await tx.contractor.findMany({
    where: { tenantId, id: { in: ids } },
    select: {
      id: true,
      requiredDocuments: true,
      documents: { where: { pendingCheck: false }, select: { typeKey: true, expiresOn: true } },
    },
  });
  for (const company of companies) {
    const held = company.documents.map((doc) => ({
      typeKey: doc.typeKey,
      expiresOn: doc.expiresOn ? dayOf(doc.expiresOn) : null,
    }));
    const problems = documentProblems(company.requiredDocuments, held, today);
    facts.get(company.id)!.compliance = {
      required: company.requiredDocuments.length,
      current: company.requiredDocuments.length - problems.length,
    };
  }

  if (scope) {
    const jobs = await tx.workOrder.findMany({
      where: { AND: [scope, { tenantId, contractorId: { in: ids }, createdAt: { gte: from } }] },
      select: {
        id: true,
        contractorId: true,
        assetId: true,
        status: true,
        currency: true,
        requestId: true,
        attendDueAt: true,
        attendedAt: true,
        slaPausedAt: true,
        completedAt: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: MAX_JOBS,
    });
    const live = jobs.filter((job) => job.status !== 'cancelled');
    // Creation times (ascending, as read) of each company's jobs per asset, so a repeat visit is a lookup.
    const visits = new Map<string, number[]>();
    for (const job of live) {
      if (!job.assetId) continue;
      const key = `${job.contractorId}:${job.assetId}`;
      visits.set(key, [...(visits.get(key) ?? []), job.createdAt.getTime()]);
    }
    for (const job of live) {
      const own = facts.get(job.contractorId!)!;
      own.jobs += 1;
      // Attendance counts a job once its target has passed: attended in time is met, anything else is missed, except
      // while the job's clock is stopped (awaiting access, parts or approval).
      if (job.attendDueAt) {
        if (job.attendedAt) own.attendance.push(job.attendedAt <= job.attendDueAt);
        else if (job.attendDueAt < now && !job.slaPausedAt) own.attendance.push(false);
      }
      // First-time fix: a finished job with no later job for the same asset and company inside the repeat window.
      if (job.completedAt) {
        const until = job.completedAt.getTime() + REPEAT_VISIT_DAYS * DAY_MS;
        const done = job.completedAt.getTime();
        const repeated =
          job.assetId !== null &&
          (visits.get(`${job.contractorId}:${job.assetId}`) ?? []).some((at) => at > done && at <= until);
        own.firstTimeFix.push(!repeated);
      }
    }

    const requestIds = live.flatMap((job) => (job.requestId ? [job.requestId] : []));
    const rated = requestIds.length
      ? await tx.serviceRequest.findMany({
          where: { tenantId, id: { in: requestIds }, rating: { not: null } },
          select: { id: true, rating: true },
        })
      : [];
    const ratings = new Map(rated.map((request) => [request.id, request.rating!]));
    for (const job of live) {
      const rating = job.requestId ? ratings.get(job.requestId) : undefined;
      if (rating !== undefined) facts.get(job.contractorId!)!.ratings.push(rating);
    }

    // Quote accuracy: the awarded quote against what the finished job cost, in the same currency.
    const awarded = await tx.rfqQuote.findMany({
      where: {
        tenantId,
        contractorId: { in: ids },
        status: 'awarded',
        rfq: { status: 'awarded', workOrderId: { not: null }, awardedAt: { gte: from } },
      },
      select: { contractorId: true, totalMinor: true, rfq: { select: { workOrderId: true, currency: true } } },
    });
    const byJob = new Map(live.map((job) => [job.id, job]));
    const costs = await tx.workOrderCost.groupBy({
      by: ['workOrderId'],
      where: {
        tenantId,
        workOrderId: { in: awarded.flatMap((quote) => (quote.rfq.workOrderId ? [quote.rfq.workOrderId] : [])) },
      },
      _sum: { amountMinor: true },
    });
    const spent = new Map(costs.map((row) => [row.workOrderId, row._sum.amountMinor ?? 0]));
    for (const quote of awarded) {
      const job = byJob.get(quote.rfq.workOrderId!);
      const actual = spent.get(quote.rfq.workOrderId!) ?? 0;
      if (
        !job ||
        job.contractorId !== quote.contractorId ||
        !job.completedAt ||
        job.currency !== quote.rfq.currency ||
        actual <= 0
      )
        continue;
      facts.get(quote.contractorId)!.quotes.push({ quotedMinor: quote.totalMinor, actualMinor: actual });
    }
  }

  for (const id of ids) result.set(id, scoreContractor(id, window, facts.get(id)!));
  return result;
}

/** The directory's ranking: every company with its scorecard, best first. */
export async function ranking(
  tx: Tx,
  tenantId: string,
  scope: Prisma.WorkOrderWhereInput | null,
  status?: string,
): Promise<ContractorRanking[]> {
  const rows = await tx.contractor.findMany({
    where: { tenantId, ...(status ? { status } : {}) },
    select: { id: true, name: true, number: true, status: true, preferred: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: 500,
  });
  const cards = await scorecards(
    tx,
    tenantId,
    rows.map((row) => row.id),
    scope,
  );
  return rankContractors(rows.map((row) => ({ ...cards.get(row.id)!, ...row })));
}
