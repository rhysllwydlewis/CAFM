import { describe, expect, it } from 'vitest';
import { complianceStatus, type ComplianceStatusInput } from '@fmstead/shared';

const today = '2026-11-29';
const base: ComplianceStatusInput = {
  notApplicable: false,
  firstDueOn: null,
  frequencyMonths: 12,
  warnDays: 60,
  latest: null,
  openRemedials: 0,
};
const cert = (issuedOn: string, expiresOn: string | null = null, result: 'pass' | 'fail' = 'pass') => ({
  issuedOn,
  expiresOn,
  result,
});

describe('complianceStatus', () => {
  it('is not applicable whatever else is recorded', () => {
    const state = complianceStatus({ ...base, notApplicable: true, latest: cert('2020-01-01') }, today);
    expect(state).toEqual({ status: 'not_applicable', dueOn: null, reason: 'not_applicable' });
  });

  it('is never compliant without a certificate', () => {
    expect(complianceStatus(base, today).status).toBe('overdue');
    expect(complianceStatus({ ...base, firstDueOn: '2026-11-28' }, today).status).toBe('overdue');
    expect(complianceStatus({ ...base, firstDueOn: today }, today)).toMatchObject({ status: 'due_soon', dueOn: today });
    expect(complianceStatus({ ...base, firstDueOn: '2027-06-01' }, today).status).toBe('due_soon');
  });

  it('runs a certificate to its own expiry, else to the type’s frequency from the day it was issued', () => {
    expect(complianceStatus({ ...base, latest: cert('2026-11-01', '2027-11-01') }, today)).toMatchObject({
      status: 'compliant',
      dueOn: '2027-11-01',
    });
    expect(complianceStatus({ ...base, latest: cert('2026-02-28') }, today)).toMatchObject({
      status: 'compliant',
      dueOn: '2027-02-28',
    });
    // A 29 February issue date lands on the last day of February a year later.
    expect(complianceStatus({ ...base, latest: cert('2024-02-29'), frequencyMonths: 12 }, '2024-03-01').dueOn).toBe(
      '2025-02-28',
    );
  });

  it('warns inside the warning window and goes overdue the day after the date', () => {
    const due = (expiresOn: string) => complianceStatus({ ...base, latest: cert('2025-12-01', expiresOn) }, today);
    expect(due('2027-01-29').status).toBe('compliant'); // 61 days left
    expect(due('2027-01-28')).toMatchObject({ status: 'due_soon', reason: 'expiring' }); // exactly 60 left
    expect(due(today)).toMatchObject({ status: 'due_soon' });
    expect(due('2026-11-28')).toMatchObject({ status: 'overdue', reason: 'expired' });
  });

  it('is overdue after a failed check even though the date has not run out', () => {
    const state = complianceStatus({ ...base, latest: cert('2026-11-20', '2027-11-20', 'fail') }, today);
    expect(state).toMatchObject({ status: 'overdue', reason: 'failed' });
  });

  it('is compliant with actions only while it is otherwise compliant', () => {
    const inDate = { ...base, latest: cert('2026-11-01', '2027-11-01'), openRemedials: 2 };
    expect(complianceStatus(inDate, today).status).toBe('compliant_with_actions');
    expect(complianceStatus({ ...inDate, latest: cert('2026-11-01', '2026-12-15') }, today).status).toBe('due_soon');
    expect(complianceStatus({ ...inDate, latest: cert('2024-11-01', '2025-11-01') }, today).status).toBe('overdue');
  });

  it('is compliant with no end date for a one-off check', () => {
    const state = complianceStatus({ ...base, frequencyMonths: null, latest: cert('2020-01-01') }, today);
    expect(state).toMatchObject({ status: 'compliant', dueOn: null, reason: 'no_expiry' });
  });
});
