import 'server-only';
import type { InspectionSection } from '@fmstead/shared';
import { apiGet } from './api';

export interface InspectionSummary {
  id: string;
  number: string;
  templateName: string;
  locationName: string;
  assigneeId: string | null;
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
/** Every place the person can see, following the API's pages (it returns at most 100 at a time). */
export async function inspectionPlaces(): Promise<PlaceOption[]> {
  const places: PlaceOption[] = [];
  let after: string | null = null;
  for (let page = 0; page < 20; page++) {
    const query: string = '/locations?limit=100' + (after ? `&after=${encodeURIComponent(after)}` : '');
    const body: { items: PlaceOption[]; nextCursor: string | null } = await read(query);
    places.push(...body.items.map(({ id, name }) => ({ id, name })));
    if (!body.nextCursor) break;
    after = body.nextCursor;
  }
  return places;
}

async function readOne<T>(path: string): Promise<T | null> {
  const response = await apiGet(path);
  if ([400, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not load this record.');
  return response.json() as Promise<T>;
}
export const inspectionRecord = (id: string) => readOne<InspectionRecord>('/inspections/' + encodeURIComponent(id));
export const inspectionTemplate = async (id: string) =>
  (await inspectionTemplates()).find((template) => template.id === id) ?? null;

export interface InspectionActionRow {
  id: string;
  inspectionId: string;
  inspectionNumber: string | null;
  locationName: string | null;
  title: string;
  description: string | null;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  dueOn: string;
  assigneeId: string | null;
  assigneeName: string | null;
  status: 'open' | 'in_progress' | 'done' | 'cancelled';
  closedNote: string | null;
  version: number;
}

export interface InspectionScheduleRow {
  id: string;
  name: string;
  templateId: string;
  templateName: string;
  locationId: string;
  locationName: string;
  assetId: string | null;
  assigneeId: string | null;
  unit: 'day' | 'week' | 'month' | 'year';
  interval: number;
  startOn: string;
  endsOn: string | null;
  leadDays: number;
  active: boolean;
  nextDueOn: string | null;
  version: number;
}

export const inspectionActions = (status?: string, mine?: boolean) => {
  const search = new URLSearchParams();
  if (status) search.set('status', status);
  if (mine) search.set('mine', '1');
  return read<InspectionActionRow[]>('/inspections/actions' + (search.size ? '?' + search : ''));
};
export const inspectionSchedules = () => read<InspectionScheduleRow[]>('/inspections/schedules');

export interface RoundSummary {
  id: string;
  name: string;
  description: string | null;
  locationId: string;
  locationName: string;
  assigneeName: string | null;
  assigneeId?: string | null;
  active: boolean;
  version: number;
  checkpointCount: number;
  lastWalkedAt: string | null;
  checkpoints?: {
    id: string;
    label: string;
    instructions: string | null;
    locationId?: string | null;
    assetId?: string | null;
    required: boolean;
    active: boolean;
    code?: string;
  }[];
}

export interface RoundRun {
  id: string;
  roundId: string;
  roundName: string;
  locationName: string;
  status: 'in_progress' | 'completed' | 'abandoned';
  startedById: string;
  startedByName: string;
  startedAt: string;
  endedAt: string | null;
  version: number;
  checkpoints: { id: string; label: string; required: boolean; position: number; scanned: boolean }[];
  scans: { id: string; checkpointId: string; method: string; outcome: 'ok' | 'issue'; note: string | null }[];
  requiredCount: number;
  requiredScanned: number;
  issueCount: number;
}

export const inspectionRounds = () => read<RoundSummary[]>('/inspections/rounds');
export const inspectionRound = (id: string) => readOne<RoundSummary>('/inspections/rounds/' + encodeURIComponent(id));
export const roundRuns = (mine?: boolean) => read<RoundRun[]>('/inspections/rounds/runs' + (mine ? '?mine=1' : ''));
export const roundRun = (id: string) => readOne<RoundRun>('/inspections/rounds/runs/' + encodeURIComponent(id));
