import 'server-only';
import type { PortalSiteVisits, SiteAccessRuleView, SiteInductionView, SiteVisitView } from '@fmstead/shared';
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

/** The sites the person can see, with each one's rule (null when none is set). Capped so a very large estate stays fast. */
export async function siteRuleList(): Promise<{ id: string; name: string; rule: SiteAccessRuleView | null }[]> {
  const sites: { id: string; name: string }[] = [];
  let after: string | undefined;
  while (sites.length < 200) {
    const response = await apiGet(
      `/locations?limit=100&kind=site${after ? `&after=${encodeURIComponent(after)}` : ''}`,
    );
    if (!response.ok) break;
    const page = (await response.json()) as { items: { id: string; name: string }[]; nextCursor: string | null };
    sites.push(...page.items.map(({ id, name }) => ({ id, name })));
    if (!page.nextCursor) break;
    after = page.nextCursor;
  }
  sites.sort((a, b) => a.name.localeCompare(b.name, 'en-GB'));
  return Promise.all(
    sites.map(async (site) => {
      const response = await apiGet('/site-visits/rules/' + encodeURIComponent(site.id));
      // The API answers with an empty body when the site has no rule.
      const text = response.ok ? await response.text() : '';
      return { ...site, rule: text ? (JSON.parse(text) as SiteAccessRuleView | null) : null };
    }),
  );
}

export async function siteInductionList(locationId: string): Promise<SiteInductionView[]> {
  const response = await apiGet('/site-visits/inductions?locationId=' + encodeURIComponent(locationId));
  if (!response.ok) throw new Error('Could not load inductions.');
  return (await response.json()) as SiteInductionView[];
}
