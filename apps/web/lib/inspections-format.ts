export type InspectionStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
export type InspectionOutcome = 'pass' | 'fail' | 'not_scored' | null;

export const STATUS_LABELS: Record<InspectionStatus, string> = {
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};
export const outcomeBadge = (outcome: InspectionOutcome) =>
  outcome === 'pass' ? 'success' : outcome === 'fail' ? 'danger' : 'outline';
export const outcomeLabel = (outcome: InspectionOutcome) =>
  outcome === 'pass' ? 'Pass' : outcome === 'fail' ? 'Fail' : 'Not scored';
