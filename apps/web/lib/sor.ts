import 'server-only';
import type { SorItemView, SorLibraryView, SorSource } from '@fmstead/shared';
import { apiGet } from './api';

export async function sorLibraries(retired = false): Promise<SorLibraryView[] | null> {
  const response = await apiGet('/sor/libraries' + (retired ? '?retired=1' : ''));
  if (response.status === 403) return null;
  if (!response.ok) throw new Error('Could not load schedules of rates.');
  return (await response.json()) as SorLibraryView[];
}

export interface SorItemPage {
  library: {
    id: string;
    name: string;
    source: SorSource;
    edition: string | null;
    currency: string;
    description: string | null;
    version: number;
    active: boolean;
    itemCount: number;
  };
  items: SorItemView[];
  nextCursor: string | null;
}

export async function sorItems(
  id: string,
  filters: { q?: string; after?: string; retired?: boolean } = {},
): Promise<SorItemPage | null> {
  const search = new URLSearchParams({ limit: '50' });
  if (filters.q) search.set('q', filters.q);
  if (filters.after) search.set('after', filters.after);
  if (filters.retired) search.set('retired', '1');
  const response = await apiGet(`/sor/libraries/${encodeURIComponent(id)}/items?${search.toString()}`);
  if ([400, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load the rates.');
  return (await response.json()) as SorItemPage;
}
