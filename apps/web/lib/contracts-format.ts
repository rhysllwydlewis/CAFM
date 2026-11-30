import { CONTRACT_STATE_LABELS, type ContractState } from '@fmstead/shared';

export { contractMoney, contractMoneyShort } from '@fmstead/shared';

export const stateBadge = (state: ContractState) =>
  ({
    draft: 'outline',
    upcoming: 'primary',
    active: 'success',
    ending: 'warning',
    expired: 'danger',
    terminated: 'outline',
  })[state];

export const stateLabel = (state: ContractState) => CONTRACT_STATE_LABELS[state];

/** "in 16 months", "in 12 days", "today" or "3 days ago", for how far off a contract date is. */
export function daysText(daysLeft: number): string {
  if (daysLeft === 0) return 'today';
  const count = Math.abs(daysLeft);
  const text = count >= 60 ? `${Math.round(count / 30.4)} months` : `${count} ${count === 1 ? 'day' : 'days'}`;
  return daysLeft > 0 ? `in ${text}` : `${text} ago`;
}
