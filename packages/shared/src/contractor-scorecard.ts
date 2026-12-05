/**
 * Contractor performance scorecards (P2A-03f): the arithmetic, kept apart from the database so it can be tested
 * on its own. The API gathers the facts for a contractor over the last twelve months and `scoreContractor` turns
 * them into percentages, a rating and a ranking score.
 */

/** How far back a scorecard looks, in months. */
export const SCORECARD_MONTHS = 12;
/** A repeat visit to the same asset by the same company within this many days means the first visit did not fix it. */
export const REPEAT_VISIT_DAYS = 14;
/** The targets shown beside each figure. They are the same for every organisation until targets can be set. */
export const SCORECARD_TARGETS = { attendance: 95, firstTimeFix: 85, quoteAccuracy: 90, csat: 4 } as const;

export type ScorecardMeasure = 'attendance' | 'firstTimeFix' | 'quoteAccuracy' | 'csat' | 'compliance';
export const SCORECARD_MEASURES: readonly ScorecardMeasure[] = [
  'attendance',
  'firstTimeFix',
  'quoteAccuracy',
  'csat',
  'compliance',
];

/** One figure on a scorecard. `value` is null when there is nothing to measure yet; `sample` says how much it rests on. */
export interface ScorecardFigure {
  /** A percentage from 0 to 100, or for `csat` a rating from 1 to 5 to one decimal place. */
  value: number | null;
  sample: number;
  target: number | null;
}

export interface ContractorScorecard {
  contractorId: string;
  /** The first day looked at and the last, as UK dates. */
  from: string;
  to: string;
  attendance: ScorecardFigure;
  firstTimeFix: ScorecardFigure;
  quoteAccuracy: ScorecardFigure;
  csat: ScorecardFigure;
  compliance: ScorecardFigure;
  jobs: number;
  /** The mean of the figures that have a value, each out of 100 (a rating counts as a fifth of 100 per point). Null if none. */
  score: number | null;
}

export interface ContractorRanking extends ContractorScorecard {
  name: string;
  number: string;
  status: string;
  preferred: boolean;
  /** 1 for the best. Null for a company with no score yet, which is listed last. */
  rank: number | null;
}

export interface ScorecardFacts {
  /** Jobs that had an attendance target: whether each was met. Open jobs not yet due are left out by the caller. */
  attendance: boolean[];
  /** Finished jobs: whether each needed no repeat visit. */
  firstTimeFix: boolean[];
  /** For each finished job with an awarded quote: quote and actual cost, in the same currency. */
  quotes: { quotedMinor: number; actualMinor: number }[];
  /** Ratings from 1 to 5. */
  ratings: number[];
  /** Required documents held and current, out of those required. */
  compliance: { required: number; current: number };
  jobs: number;
}

const percent = (part: number, whole: number) => (whole === 0 ? null : Math.round((part / whole) * 1000) / 10);

/** How close an actual cost came to its quote: 100 when they match, falling to 0 as the gap reaches the quote itself. */
export function quoteAccuracyOf(quotedMinor: number, actualMinor: number): number {
  if (quotedMinor <= 0) return 0;
  return Math.max(0, 100 - (Math.abs(actualMinor - quotedMinor) / quotedMinor) * 100);
}

export function scoreContractor(
  contractorId: string,
  window: { from: string; to: string },
  facts: ScorecardFacts,
): ContractorScorecard {
  const met = (list: boolean[]) => list.filter(Boolean).length;
  const figure = (value: number | null, sample: number, target: number | null): ScorecardFigure => ({
    value,
    sample,
    target,
  });
  const accuracies = facts.quotes
    .filter((quote) => quote.quotedMinor > 0)
    .map((quote) => quoteAccuracyOf(quote.quotedMinor, quote.actualMinor));
  const accuracy = accuracies.length
    ? Math.round((accuracies.reduce((sum, value) => sum + value, 0) / accuracies.length) * 10) / 10
    : null;
  const csat = facts.ratings.length
    ? Math.round((facts.ratings.reduce((sum, value) => sum + value, 0) / facts.ratings.length) * 10) / 10
    : null;
  const card = {
    contractorId,
    from: window.from,
    to: window.to,
    attendance: figure(
      percent(met(facts.attendance), facts.attendance.length),
      facts.attendance.length,
      SCORECARD_TARGETS.attendance,
    ),
    firstTimeFix: figure(
      percent(met(facts.firstTimeFix), facts.firstTimeFix.length),
      facts.firstTimeFix.length,
      SCORECARD_TARGETS.firstTimeFix,
    ),
    quoteAccuracy: figure(accuracy, accuracies.length, SCORECARD_TARGETS.quoteAccuracy),
    csat: figure(csat, facts.ratings.length, SCORECARD_TARGETS.csat),
    compliance: figure(
      facts.compliance.required === 0 ? null : percent(facts.compliance.current, facts.compliance.required),
      facts.compliance.required,
      100,
    ),
    jobs: facts.jobs,
  };
  const parts = [
    card.attendance.value,
    card.firstTimeFix.value,
    card.quoteAccuracy.value,
    card.csat.value === null ? null : card.csat.value * 20,
    card.compliance.value,
  ].filter((value): value is number => value !== null);
  const score = parts.length
    ? Math.round((parts.reduce((sum, value) => sum + value, 0) / parts.length) * 10) / 10
    : null;
  return { ...card, score };
}

/** Best first: by score, then preferred suppliers, then name. Companies with no score yet go last and have no rank. */
export function rankContractors<T extends { score: number | null; preferred: boolean; name: string }>(
  items: T[],
): (T & { rank: number | null })[] {
  const sorted = [...items].sort(
    (a, b) =>
      (b.score ?? -1) - (a.score ?? -1) || Number(b.preferred) - Number(a.preferred) || a.name.localeCompare(b.name),
  );
  let rank = 0;
  return sorted.map((item) => ({ ...item, rank: item.score === null ? null : ++rank }));
}
