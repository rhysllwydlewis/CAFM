import 'server-only';
import type {
  AttachmentItem,
  ContractDetail,
  ContractKind,
  ContractState,
  ContractSummary,
  LocationPage,
} from '@fmstead/shared';
import { apiGet } from './api';

export type ContractDateRow = {
  key: string;
  kind: string;
  label: string;
  on: string;
  daysLeft: number;
  contractId: string;
  contractNumber: string;
  contractName: string;
};

export async function contractList(filters: { kind?: ContractKind; state?: ContractState; q?: string } = {}) {
  const search = new URLSearchParams(Object.entries(filters).flatMap(([key, value]) => (value ? [[key, value]] : [])));
  const response = await apiGet('/contracts' + (search.size ? '?' + search.toString() : ''));
  // Contracts are for people who can see every site: someone limited to some sites is refused.
  if (response.status === 403) return null;
  if (!response.ok) throw new Error('Could not load contracts.');
  return ((await response.json()) as { items: ContractSummary[] }).items;
}

export async function contractDates(days = 120) {
  const response = await apiGet('/contracts/critical-dates?days=' + days);
  if (!response.ok) throw new Error('Could not load contract dates.');
  return ((await response.json()) as { items: ContractDateRow[] }).items;
}

export async function contractDetail(id: string): Promise<ContractDetail | null> {
  const response = await apiGet('/contracts/' + encodeURIComponent(id));
  if ([400, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load this contract.');
  return (await response.json()) as ContractDetail;
}

export async function contractFiles(id: string): Promise<AttachmentItem[]> {
  const response = await apiGet(`/contracts/${encodeURIComponent(id)}/attachments`);
  return response.ok ? ((await response.json()) as AttachmentItem[]) : [];
}

export type OwnerOption = { id: string; name: string; role: string };

/** The people who can look after a contract. Empty if the list cannot be read. */
export async function contractOwnerOptions(): Promise<OwnerOption[]> {
  const response = await apiGet('/contracts/owner-options');
  return response.ok ? ((await response.json()) as OwnerOption[]) : [];
}

/** The most places of one kind the picker loads, so a very large estate cannot make the page slow. */
const MAX_PLACES_PER_KIND = 1000;

/**
 * The sites and buildings the person can see, for choosing what a contract covers. Rooms and floors are inside
 * them, so they are covered anyway. Empty if their role cannot list places.
 */
export async function contractPlaces() {
  const pages = await Promise.all(
    (['site', 'building'] as const).map(async (kind) => {
      const items: LocationPage['items'] = [];
      let after: string | undefined;
      while (items.length < MAX_PLACES_PER_KIND) {
        const response = await apiGet(`/locations?limit=100&kind=${kind}${after ? `&after=${after}` : ''}`);
        if (!response.ok) break;
        const page = (await response.json()) as LocationPage;
        items.push(...page.items);
        if (!page.nextCursor) break;
        after = page.nextCursor;
      }
      return items;
    }),
  );
  return pages
    .flat()
    .map((item) => ({ id: item.id, name: item.code ? `${item.name} (${item.code})` : item.name, kind: item.kind }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en-GB'));
}
