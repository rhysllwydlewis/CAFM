import 'server-only';
import type { PortalOverview, PortalRfq } from '@fmstead/shared';
import { apiGet } from './api';

/** The signed-in contractor's company, its jobs and its documents running out. Null when the account has no company. */
export async function contractorPortal(): Promise<PortalOverview | null> {
  const response = await apiGet('/contractor-portal');
  if (response.status === 403 || response.status === 404) return null;
  if (!response.ok) throw new Error('Could not load your jobs.');
  return (await response.json()) as PortalOverview;
}

/** The requests for quotes the signed-in company was asked about. Empty when the account has no company. */
export async function portalRfqs(): Promise<PortalRfq[]> {
  const response = await apiGet('/contractor-portal/rfqs');
  if (response.status === 403 || response.status === 404) return [];
  if (!response.ok) throw new Error('Could not load your requests for quotes.');
  return (await response.json()) as PortalRfq[];
}

/** One request the company was asked about, or null when it wasn't asked. */
export async function portalRfq(id: string): Promise<PortalRfq | null> {
  const response = await apiGet('/contractor-portal/rfqs/' + encodeURIComponent(id));
  if ([400, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load this request.');
  return (await response.json()) as PortalRfq;
}
