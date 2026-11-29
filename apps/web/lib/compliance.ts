import 'server-only';
import type {
  ComplianceRemedialRecord,
  ComplianceRequirementDetail,
  ComplianceRequirementRecord,
} from '@fmstead/shared';
import { apiGet } from './api';

async function read<T>(path: string): Promise<T> {
  const response = await apiGet('/compliance' + path);
  if (!response.ok) throw new Error('Could not load compliance.');
  return response.json() as Promise<T>;
}

export const complianceRequirements = (filters: { locationId?: string; typeId?: string; status?: string } = {}) => {
  const search = new URLSearchParams(Object.entries(filters).flatMap(([key, value]) => (value ? [[key, value]] : [])));
  return read<ComplianceRequirementRecord[]>('/requirements' + (search.size ? '?' + search.toString() : ''));
};
export const complianceRemedials = (state?: 'open' | 'closed') =>
  read<ComplianceRemedialRecord[]>('/remedials' + (state ? '?state=' + state : ''));

export async function complianceRequirement(id: string): Promise<ComplianceRequirementDetail | null> {
  const response = await apiGet('/compliance/requirements/' + encodeURIComponent(id));
  if ([400, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load this requirement.');
  return response.json() as Promise<ComplianceRequirementDetail>;
}
