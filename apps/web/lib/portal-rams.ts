import 'server-only';
import type { PortalRams } from '@fmstead/shared';
import { apiGet } from './api';

/** The approved RAMS written for the signed-in contractor's company. Null when the account can't see them. */
export async function portalRams(): Promise<PortalRams[] | null> {
  const response = await apiGet('/contractor-portal/rams');
  if ([403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load your method statements.');
  return ((await response.json()) as { items: PortalRams[] }).items;
}
