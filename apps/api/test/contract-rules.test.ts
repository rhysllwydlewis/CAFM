import { describe, expect, it } from 'vitest';
import {
  contractAlertStage,
  contractMoney,
  contractMoneyShort,
  contractLocationsSchema,
  contractSchema,
  contractSlaSchema,
  contractState,
  criticalDates,
  minutesText,
  monthlyFeeMinor,
  updateContractSchema,
} from '@fmstead/shared';

const base = {
  name: 'Total FM',
  kind: 'client' as const,
  counterparty: 'Riverside Academy Trust',
  startsOn: '2025-04-01',
  endsOn: '2028-03-31',
};

describe('contract details', () => {
  it('fills in the defaults', () => {
    expect(contractSchema.parse(base)).toMatchObject({
      status: 'draft',
      autoRenews: false,
      noticeDays: 90,
      currency: 'GBP',
      escalation: [],
    });
  });

  it('refuses dates that do not fit together', () => {
    const issues = (value: object) => {
      const result = contractSchema.safeParse({ ...base, ...value });
      return result.success ? [] : result.error.issues.map((issue) => issue.message);
    };
    expect(issues({ endsOn: '2025-03-31' })).toContain('The end date can’t be before the start date.');
    expect(issues({ breakOn: '2025-03-31' })).toContain('The break date can’t be before the start date.');
    expect(issues({ breakOn: '2028-04-01' })).toContain('The break date can’t be after the end date.');
    expect(issues({ endsOn: null, autoRenews: true })).toContain(
      'A contract that renews needs an end date to renew from.',
    );
    expect(issues({ startsOn: '2025-02-30' })).toContain('Use a real date.');
    expect(issues({ breakOn: '2026-09-30' })).toEqual([]);
  });

  it('keeps money in whole minor units within the limit', () => {
    expect(contractSchema.safeParse({ ...base, annualValueMinor: 68_400_000 }).success).toBe(true);
    expect(contractSchema.safeParse({ ...base, annualValueMinor: 684_000.5 }).success).toBe(false);
    expect(contractSchema.safeParse({ ...base, annualValueMinor: -1 }).success).toBe(false);
    expect(contractSchema.safeParse({ ...base, annualValueMinor: 2_000_000_001 }).success).toBe(false);
    expect(contractSchema.safeParse({ ...base, currency: 'gbp' }).success).toBe(true);
    expect(contractSchema.safeParse({ ...base, currency: 'pounds' }).success).toBe(false);
  });

  it('never lets an edit fall back to a draft', () => {
    expect(updateContractSchema.safeParse({ ...base, version: 1 }).success).toBe(false);
    expect(updateContractSchema.safeParse({ ...base, version: 1, status: 'active' }).success).toBe(true);
  });

  it('refuses fields it does not know', () => {
    expect(contractSchema.safeParse({ ...base, tenantId: crypto.randomUUID() }).success).toBe(false);
  });
});

describe('contract service levels', () => {
  const row = { priority: 1, respondMinutes: 15, attendMinutes: 60, fixMinutes: 240, businessHours: false };

  it('takes each priority once, with times that run in order', () => {
    expect(contractSlaSchema.safeParse({ version: 1, rows: [row, { ...row, priority: 2 }] }).success).toBe(true);
    expect(contractSlaSchema.safeParse({ version: 1, rows: [row, row] }).success).toBe(false);
    expect(contractSlaSchema.safeParse({ version: 1, rows: [{ ...row, attendMinutes: 10 }] }).success).toBe(false);
    expect(contractSlaSchema.safeParse({ version: 1, rows: [{ ...row, fixMinutes: 30 }] }).success).toBe(false);
    expect(contractSlaSchema.safeParse({ version: 1, rows: [{ ...row, priority: 5 }] }).success).toBe(false);
    expect(contractSlaSchema.safeParse({ version: 1, rows: [{ ...row, respondMinutes: 0 }] }).success).toBe(false);
  });

  it('takes each place once', () => {
    const id = crypto.randomUUID();
    expect(contractLocationsSchema.safeParse({ version: 1, locationIds: [id] }).success).toBe(true);
    expect(contractLocationsSchema.safeParse({ version: 1, locationIds: [id, id] }).success).toBe(false);
  });

  it('writes times for people', () => {
    expect(minutesText(15)).toBe('15 min');
    expect(minutesText(60)).toBe('1 h');
    expect(minutesText(90)).toBe('1 h 30 min');
    expect(minutesText(1440)).toBe('1 day');
    expect(minutesText(4320)).toBe('3 days');
  });
});

describe('where a contract stands', () => {
  const term = { status: 'active' as const, startsOn: '2025-04-01', endsOn: '2028-03-31', noticeDays: 90 };

  it('reads the status and the dates together', () => {
    expect(contractState({ ...term, status: 'draft' }, '2026-06-01')).toBe('draft');
    expect(contractState({ ...term, status: 'terminated' }, '2026-06-01')).toBe('terminated');
    expect(contractState(term, '2025-03-31')).toBe('upcoming');
    expect(contractState(term, '2026-06-01')).toBe('active');
    expect(contractState(term, '2028-03-31')).toBe('ending');
    expect(contractState(term, '2028-01-01')).toBe('ending');
    expect(contractState(term, '2027-12-31')).toBe('active');
    expect(contractState(term, '2028-04-01')).toBe('expired');
    expect(contractState({ ...term, endsOn: null }, '2099-01-01')).toBe('active');
  });

  it('works out a month of the fee to the nearest penny', () => {
    expect(monthlyFeeMinor(68_400_000)).toBe(5_700_000);
    expect(monthlyFeeMinor(100)).toBe(8);
    expect(monthlyFeeMinor(null)).toBeNull();
  });
});

describe('critical dates and alerts', () => {
  const term = {
    status: 'active' as const,
    startsOn: '2025-04-01',
    endsOn: '2027-12-31',
    noticeDays: 90,
    breakOn: '2026-12-31',
  };

  it('lists the break, notice and end dates in order, with the days left, and leaves out one long past', () => {
    const dates = criticalDates(term, [], '2026-11-30');
    expect(dates.map(({ kind, on, daysLeft }) => [kind, on, daysLeft])).toEqual([
      ['break', '2026-12-31', 31],
      ['notice', '2027-10-02', 306],
      ['end', '2027-12-31', 396],
    ]);
  });

  it('drops dates that went by long ago, and ones marked done', () => {
    const dates = criticalDates(
      term,
      [
        { id: 'a', label: 'Price review', on: '2026-12-15', done: false },
        { id: 'b', label: 'Insurance', on: '2026-12-20', done: true },
      ],
      '2027-01-15',
    );
    expect(dates.map(({ kind }) => kind)).toEqual(['break', 'notice', 'end']);
    expect(
      criticalDates(term, [{ id: 'a', label: 'Price review', on: '2027-02-01', done: false }], '2027-01-15').find(
        ({ kind }) => kind === 'custom',
      ),
    ).toMatchObject({
      kind: 'custom',
      label: 'Price review',
      daysLeft: 17,
    });
  });

  it('says a renewing contract renews rather than ends', () => {
    const labels = criticalDates({ ...term, autoRenews: true, breakOn: null }, [], '2027-09-01').map(
      ({ label }) => label,
    );
    expect(labels).toEqual(['Last day to give notice not to renew', 'Renews']);
  });

  it('warns once per stage and catches up a missed day', () => {
    expect(contractAlertStage(120)).toBeNull();
    expect(contractAlertStage(91)).toBeNull();
    expect(contractAlertStage(90)).toBe('90');
    expect(contractAlertStage(75)).toBe('90');
    expect(contractAlertStage(59)).toBe('60');
    expect(contractAlertStage(30)).toBe('30');
    expect(contractAlertStage(8)).toBe('14');
    expect(contractAlertStage(0)).toBe('7');
    expect(contractAlertStage(-1)).toBe('past');
  });
});

describe('money on a contract', () => {
  it('reads minor units in the currency they are in', () => {
    expect(contractMoney(68_400_000, 'GBP')).toBe('£684,000');
    expect(contractMoney(5_700_050, 'GBP')).toBe('£57,000.50');
    // A currency with no decimals is not divided by a hundred.
    expect(contractMoney(684_000, 'JPY')).toBe('JP¥684,000');
    expect(contractMoney(null, 'GBP')).toBe('—');
  });

  it('shortens a headline figure', () => {
    expect(contractMoneyShort(68_400_000, 'GBP')).toBe('£684k');
    expect(contractMoneyShort(121_500_000, 'GBP')).toBe('£1.2m');
    expect(contractMoneyShort(200_000_000, 'GBP')).toBe('£2m');
    expect(contractMoneyShort(1_860_000, 'GBP')).toBe('£18,600');
    expect(contractMoneyShort(684_000, 'JPY')).toBe('JP¥684k');
    expect(contractMoneyShort(684_000_000, 'JPY')).toBe('JP¥684m');
    expect(contractMoneyShort(null, 'GBP')).toBe('—');
  });
});
