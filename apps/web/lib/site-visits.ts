import 'server-only';
import type { PortalSiteVisits, SiteVisitView } from '@fmstead/shared';
import { apiGet } from './api';

/** Where the signed-in contractor is signed in, the sites they can sign in to and their recent visits. Null with no company. */
export async function portalSiteVisits(): Promise<PortalSiteVisits | null> {
  const response = await apiGet('/contractor-portal/site-visits');
  if ([403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load your site visits.');
  return (await response.json()) as PortalSiteVisits;
}

/** Site visits for staff, newest first. `open` keeps only the people on site now. */
export async function siteVisitList(open: boolean): Promise<SiteVisitView[]> {
  const response = await apiGet('/site-visits' + (open ? '?open=true' : ''));
  if (!response.ok) throw new Error('Could not load site visits.');
  return (await response.json()) as SiteVisitView[];
}
