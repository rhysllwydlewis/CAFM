import 'server-only';
import type { LocationPage, PermitDetail, PermitSummary, RamsDetail, RamsSummary } from '@fmstead/shared';
import { apiGet } from './api';

async function list<T>(path: string, filters: Record<string, string | undefined> = {}): Promise<T[]> {
  const search = new URLSearchParams(Object.entries(filters).flatMap(([key, value]) => (value ? [[key, value]] : [])));
  const response = await apiGet(path + (search.size ? '?' + search.toString() : ''));
  if (!response.ok) throw new Error('Could not load health and safety.');
  return ((await response.json()) as { items: T[] }).items;
}

async function one<T>(path: string): Promise<T | null> {
  const response = await apiGet(path);
  if ([400, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load this record.');
  return response.json() as Promise<T>;
}

export const permitList = (filters: { status?: string; type?: string; q?: string; workOrderId?: string } = {}) =>
  list<PermitSummary>('/permits', filters);
export const permitRecord = (id: string) => one<PermitDetail>('/permits/' + encodeURIComponent(id));
export const ramsList = (filters: { status?: string; q?: string } = {}) => list<RamsSummary>('/rams', filters);
export const ramsRecord = (id: string) => one<RamsDetail>('/rams/' + encodeURIComponent(id));

/** The first 100 places the person can see, for the request form's picker. */
export async function safetyPlaces() {
  const response = await apiGet('/locations?limit=100');
  if (!response.ok) return [];
  const page = (await response.json()) as LocationPage;
  return page.items.map((item) => ({ id: item.id, name: item.code ? `${item.name} (${item.code})` : item.name }));
}
