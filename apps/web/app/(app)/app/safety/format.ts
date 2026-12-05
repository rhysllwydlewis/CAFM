import type { PermitStatus, RamsStatus } from '@fmstead/shared';

const PERMIT_TONE: Record<PermitStatus, string> = {
  requested: 'warning',
  approved: 'info',
  issued: 'info',
  accepted: 'success',
  suspended: 'warning',
  completed: 'info',
  closed: 'outline',
  cancelled: 'outline',
};
const RAMS_TONE: Record<RamsStatus, string> = {
  draft: 'outline',
  submitted: 'warning',
  approved: 'success',
  rejected: 'danger',
  retired: 'outline',
};

export const permitBadge = (status: PermitStatus) => PERMIT_TONE[status];
export const ramsBadge = (status: RamsStatus) => RAMS_TONE[status];

const stamp = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/London',
});
export const when = (value: string | null) => (value ? stamp.format(new Date(value)) : '—');
