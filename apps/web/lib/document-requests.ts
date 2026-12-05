import 'server-only';
import type { DocumentRequestRow } from '@fmstead/shared';
import { apiGet } from './api';

export type DocumentRequestList = {
  items: DocumentRequestRow[];
  counts: { open: number; overdue: number; answered: number };
};

/** Requests for documents across all contractors, overdue first. */
export async function documentRequestList(state?: string): Promise<DocumentRequestList> {
  const response = await apiGet('/document-requests' + (state ? `?state=${encodeURIComponent(state)}` : ''));
  if (!response.ok) throw new Error('Could not load the requests for documents.');
  return (await response.json()) as DocumentRequestList;
}
