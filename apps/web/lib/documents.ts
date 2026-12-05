import 'server-only';
import type { DocumentDateState, DocumentDetail, DocumentListItem } from '@fmstead/shared';
import { apiGet } from './api';

export type FolderItem = { id: string; parentId: string | null; name: string; version: number; documentCount: number };
export type DocumentTypeItem = {
  id: string;
  key: string;
  name: string;
  requireExpiry: boolean;
  requireReview: boolean;
  requiredFields: string[];
};

async function list<T>(path: string, what: string): Promise<T[]> {
  const response = await apiGet(path);
  // The library is for people who can see every site: someone limited to some sites is refused.
  if (response.status === 403) return [];
  if (!response.ok) throw new Error(`Could not load ${what}.`);
  return (await response.json()) as T[];
}

export const documentFolders = () => list<FolderItem>('/documents/folders', 'the folders');
export const documentTypes = () => list<DocumentTypeItem>('/documents/types', 'the document types');

export async function documentList(
  filters: { folderId?: string; typeId?: string; q?: string; due?: boolean; archived?: boolean } = {},
): Promise<DocumentListItem[] | null> {
  const search = new URLSearchParams();
  if (filters.folderId) search.set('folderId', filters.folderId);
  if (filters.typeId) search.set('typeId', filters.typeId);
  if (filters.q) search.set('q', filters.q);
  if (filters.due) search.set('due', '1');
  if (filters.archived) search.set('status', 'archived');
  const response = await apiGet('/documents' + (search.size ? '?' + search.toString() : ''));
  if (response.status === 403) return null;
  if (!response.ok) throw new Error('Could not load documents.');
  return (await response.json()) as DocumentListItem[];
}

export async function documentDetail(id: string): Promise<DocumentDetail | null> {
  const response = await apiGet('/documents/' + encodeURIComponent(id));
  if ([400, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load this document.');
  return (await response.json()) as DocumentDetail;
}

export const dateBadge = (state: DocumentDateState) =>
  ({ none: '', ok: '', due_soon: 'warning', overdue: 'danger' })[state];
