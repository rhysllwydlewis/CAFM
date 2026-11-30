import { CONTRACT_STATE_LABELS, type ContractState } from '@fmstead/shared';

/** An amount of whole minor units as money, without pence for a round number of pounds. */
export function contractMoney(amountMinor: number | null, currency: string): string {
  if (amountMinor === null) return '—';
  const whole = amountMinor % 100 === 0;
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amountMinor / 100);
}

/** The value of a contract in a short form for a headline figure: £684k, £1.2m. */
export function contractMoneyShort(amountMinor: number | null, currency: string): string {
  if (amountMinor === null) return '—';
  const major = amountMinor / 100;
  if (major >= 1_000_000)
    return contractMoney(Math.round(major / 1000) * 1000 * 100, currency).replace(/,000,000$/, 'm');
  if (major >= 10_000) {
    const symbol = contractMoney(0, currency).replace(/[\d.,\s]/g, '');
    return `${symbol}${Math.round(major / 1000)}k`;
  }
  return contractMoney(amountMinor, currency);
}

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
