import 'server-only';
import type {
  AssetPage,
  ComplianceTypeRecord,
  LocationPage,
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

export async function complianceTypes() {
  return read<ComplianceTypeRecord[]>('/types');
}

/** The first 100 places and assets the person can see, for the add form's pickers. Empty if their role cannot list them. */
export async function complianceChoices() {
  const [places, assets] = await Promise.all([
    apiGet('/locations?limit=100').then((r) => (r.ok ? (r.json() as Promise<LocationPage>) : null)),
    apiGet('/assets?limit=100').then((r) => (r.ok ? (r.json() as Promise<AssetPage>) : null)),
  ]);
  return {
    places: (places?.items ?? []).map((item) => ({
      id: item.id,
      name: item.code ? `${item.name} (${item.code})` : item.name,
    })),
    assets: (assets?.items ?? []).map((item) => ({
      id: item.id,
      name: `${item.number} ${item.name}`,
      locationId: item.locationId,
    })),
  };
}

export type ResponsibleOption = { id: string; name: string; role: string };

/** The people who can be made responsible. Empty if the list cannot be read. */
export async function complianceResponsibleOptions(): Promise<ResponsibleOption[]> {
  const response = await apiGet('/compliance/requirements/responsible-options');
  return response.ok ? ((await response.json()) as ResponsibleOption[]) : [];
}
