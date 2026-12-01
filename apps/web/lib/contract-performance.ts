import 'server-only';
import type { DeductionView, ExclusionView, KpiDefinition, ScorecardView } from '@fmstead/shared';
import { apiGet } from './api';

async function read<T>(path: string): Promise<T | null> {
  const response = await apiGet(path);
  if ([400, 403, 404, 422].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load contract performance.');
  return (await response.json()) as T;
}

export const contractScorecard = (id: string, period: string) =>
  read<ScorecardView>(`/contracts/${encodeURIComponent(id)}/scorecards/${encodeURIComponent(period)}`);
export const contractKpis = (id: string) => read<KpiDefinition[]>(`/contracts/${encodeURIComponent(id)}/kpis`);
export const contractExclusions = (id: string) =>
  read<ExclusionView[]>(`/contracts/${encodeURIComponent(id)}/exclusions`);
export const contractDeductions = (id: string) =>
  read<DeductionView[]>(`/contracts/${encodeURIComponent(id)}/deductions`);
