import 'server-only';
import type { PortalOverview } from '@fmstead/shared';
import { apiGet } from './api';

/** The signed-in contractor's company, its jobs and its documents running out. Null when the account has no company. */
export async function contractorPortal(): Promise<PortalOverview | null> {
  const response = await apiGet('/contractor-portal');
  if (response.status === 403 || response.status === 404) return null;
  if (!response.ok) throw new Error('Could not load your jobs.');
  return (await response.json()) as PortalOverview;
}
