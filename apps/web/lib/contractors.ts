import 'server-only';
import type {
  AttachmentItem,
  BankingView,
  ContractorDetail,
  ContractorStatus,
  ContractorSummary,
} from '@fmstead/shared';
import { apiGet } from './api';

export interface ContractorDirectory {
  items: ContractorSummary[];
  trades: string[];
  areas: string[];
  counts: Record<ContractorStatus, number>;
}

export async function contractorList(
  filters: { q?: string; status?: ContractorStatus; trade?: string; area?: string; preferred?: boolean } = {},
): Promise<ContractorDirectory> {
  const search = new URLSearchParams(
    Object.entries({ ...filters, preferred: filters.preferred ? '1' : undefined }).flatMap(([key, value]) =>
      value ? [[key, String(value)]] : [],
    ),
  );
  const response = await apiGet('/contractors' + (search.size ? '?' + search.toString() : ''));
  if (!response.ok) throw new Error('Could not load contractors.');
  return (await response.json()) as ContractorDirectory;
}

export async function contractorDetail(id: string): Promise<ContractorDetail | null> {
  const response = await apiGet('/contractors/' + encodeURIComponent(id));
  if ([400, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load this contractor.');
  return (await response.json()) as ContractorDetail;
}

/** The bank details, for people allowed to see them. Null when none are held or they may not be seen. */
export async function contractorBanking(id: string): Promise<BankingView | null> {
  const response = await apiGet(`/contractors/${encodeURIComponent(id)}/banking`);
  if (!response.ok) return null;
  const text = await response.text();
  const body = text ? (JSON.parse(text) as Partial<BankingView>) : null;
  return body?.accountNumber ? (body as BankingView) : null;
}

export type ContractorUserOption = { membershipId: string; name: string; email: string | null };

export async function contractorUserOptions(): Promise<ContractorUserOption[]> {
  const response = await apiGet('/contractors/user-options');
  return response.ok ? ((await response.json()) as ContractorUserOption[]) : [];
}

export async function contractorDocumentFiles(documentId: string): Promise<AttachmentItem[]> {
  const response = await apiGet(`/contractor-documents/${encodeURIComponent(documentId)}/attachments`);
  return response.ok ? ((await response.json()) as AttachmentItem[]) : [];
}
