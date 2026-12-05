import 'server-only';
import type { RfqDetail, RfqStatus, RfqSummary } from '@fmstead/shared';
import { apiGet } from './api';

export async function rfqList(status?: RfqStatus): Promise<RfqSummary[]> {
  const response = await apiGet('/rfqs' + (status ? `?status=${status}` : ''));
  if (!response.ok) throw new Error('Could not load requests for quotes.');
  return (await response.json()) as RfqSummary[];
}

export async function rfqDetail(id: string): Promise<RfqDetail | null> {
  const response = await apiGet('/rfqs/' + encodeURIComponent(id));
  if ([400, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load this request.');
  return (await response.json()) as RfqDetail;
}
