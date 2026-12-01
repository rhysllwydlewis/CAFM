import {
  CONTRACTOR_STATUS_LABELS,
  SUSPENSION_REASON_LABELS,
  type ContractorStatus,
  type DocumentStatus,
  type SuspensionReason,
} from '@fmstead/shared';

export const contractorBadge = (status: ContractorStatus) =>
  ({ onboarding: 'primary', approved: 'success', suspended: 'danger', inactive: 'outline' })[status];

export const contractorStatusText = (status: ContractorStatus, reason: SuspensionReason | null) =>
  status === 'suspended' && reason ? SUSPENSION_REASON_LABELS[reason] : CONTRACTOR_STATUS_LABELS[status];

export const documentBadge = (status: DocumentStatus) =>
  ({ current: 'success', expiring: 'warning', expired: 'danger' })[status];

export const documentStatusText = (status: DocumentStatus, daysLeft: number | null) =>
  status === 'expired'
    ? 'Expired'
    : status === 'expiring'
      ? daysLeft === 0
        ? 'Expires today'
        : `Expires in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`
      : 'Current';
