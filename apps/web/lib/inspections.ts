import 'server-only';
import type { InspectionSection } from '@fmstead/shared';
import { apiGet } from './api';

export interface InspectionSummary {
  id: string;
  number: string;
  templateName: string;
  locationName: string;
  assigneeName: string | null;
  scheduledOn: string | null;
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
  outcome: 'pass' | 'fail' | 'not_scored' | null;
  scorePercent: number | null;
}

export interface InspectionAnswerRecord {
  key: string;
  value: 'pass' | 'fail' | 'na' | 'yes' | 'no' | null;
  number: number | null;
  note: string | null;
}

export interface InspectionRecord extends InspectionSummary {
  scoring: 'none' | 'pass_fail' | 'score';
  passMarkPercent: number;
  version: number;
  sections: InspectionSection[];
  answers: InspectionAnswerRecord[];
  actions: { id: string; title: string; priority: string; dueOn: string; status: string }[];
}

export interface InspectionTemplateRecord {
  id: string;
  name: string;
  description: string | null;
  discipline: string | null;
  scoring: 'none' | 'pass_fail' | 'score';
  passMarkPercent: number;
  sections: InspectionSection[];
  version: number;
  inspectionCount: number;
}

export interface PlaceOption {
  id: string;
  name: string;
}

async function read<T>(path: string): Promise<T> {
  const response = await apiGet(path);
  if (!response.ok) throw new Error('Could not load inspections.');
  return response.json() as Promise<T>;
}

export const inspectionList = (status?: string, mine?: boolean) => {
  const search = new URLSearchParams();
  if (status) search.set('status', status);
  if (mine) search.set('mine', '1');
  return read<InspectionSummary[]>('/inspections' + (search.size ? '?' + search : ''));
};
export const inspectionTemplates = () => read<InspectionTemplateRecord[]>('/inspections/templates');
export const inspectionPlaces = async () =>
  (await read<{ items: PlaceOption[] }>('/locations?limit=100')).items.map(({ id, name }) => ({ id, name }));

async function readOne<T>(path: string): Promise<T | null> {
  const response = await apiGet(path);
  if ([400, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load this record.');
  return response.json() as Promise<T>;
}
export const inspectionRecord = (id: string) => readOne<InspectionRecord>('/inspections/' + encodeURIComponent(id));
export const inspectionTemplate = async (id: string) =>
  (await inspectionTemplates()).find((template) => template.id === id) ?? null;
