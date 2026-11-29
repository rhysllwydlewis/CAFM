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

export const ACTION_STATUS_LABELS = {
  open: 'Open',
  in_progress: 'In progress',
  done: 'Done',
  cancelled: 'Cancelled',
} as const;
export const PRIORITY_LABELS = { low: 'Low', medium: 'Medium', high: 'High', urgent: 'Urgent' } as const;
export const priorityBadge = (priority: keyof typeof PRIORITY_LABELS) =>
  priority === 'urgent' || priority === 'high' ? 'danger' : priority === 'medium' ? 'warning' : 'outline';

export const UNIT_NAMES = { day: 'day', week: 'week', month: 'month', year: 'year' } as const;
/** "Every month", "Every 3 weeks". */
export const everyLabel = (unit: keyof typeof UNIT_NAMES, interval: number) =>
  interval === 1 ? `Every ${unit}` : `Every ${interval} ${unit}s`;
