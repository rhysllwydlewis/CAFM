import 'server-only';
import type { ContractorRanking, ContractorScorecard } from '@fmstead/shared';
import { apiGet } from './api';

/** Every company's scorecard, best first. Empty when the person may not see them. */
export async function contractorRanking(): Promise<ContractorRanking[]> {
  const response = await apiGet('/contractors/scorecards');
  if (response.status === 403 || response.status === 404) return [];
  if (!response.ok) throw new Error('Could not load the contractor scorecards.');
  return ((await response.json()) as { items: ContractorRanking[] }).items;
}

/** One company's scorecard, or null when it can't be shown. */
export async function contractorScorecard(id: string): Promise<ContractorScorecard | null> {
  const response = await apiGet(`/contractors/${encodeURIComponent(id)}/scorecard`);
  if ([400, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load this scorecard.');
  return (await response.json()) as ContractorScorecard;
}

/** The signed-in contractor's own scorecard, or null when the account has no company. */
export async function portalPerformance(): Promise<ContractorScorecard | null> {
  const response = await apiGet('/contractor-portal/performance');
  if ([400, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load your performance.');
  return (await response.json()) as ContractorScorecard;
}
