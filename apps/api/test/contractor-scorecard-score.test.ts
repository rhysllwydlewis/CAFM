import { describe, expect, it } from 'vitest';
import { quoteAccuracyOf, rankContractors, scoreContractor, type ScorecardFacts } from '@fmstead/shared';

const window = { from: '2025-12-05', to: '2026-12-05' };
const none: ScorecardFacts = {
  attendance: [],
  firstTimeFix: [],
  quotes: [],
  ratings: [],
  compliance: { required: 0, current: 0 },
  jobs: 0,
};

describe('contractor scorecard arithmetic', () => {
  it('has no figures and no score when there is nothing to measure', () => {
    const card = scoreContractor('c1', window, none);
    expect(card.score).toBeNull();
    expect(card.attendance).toMatchObject({ value: null, sample: 0, target: 95 });
    expect(card.compliance.value).toBeNull();
  });

  it('works out each figure and averages those that exist', () => {
    const card = scoreContractor('c1', window, {
      attendance: [true, true, true, false],
      firstTimeFix: [true, false],
      quotes: [
        { quotedMinor: 100_00, actualMinor: 100_00 },
        { quotedMinor: 100_00, actualMinor: 120_00 },
      ],
      ratings: [5, 4, 3],
      compliance: { required: 2, current: 1 },
      jobs: 6,
    });
    expect(card.attendance.value).toBe(75);
    expect(card.firstTimeFix.value).toBe(50);
    expect(card.quoteAccuracy.value).toBe(90);
    expect(card.csat).toMatchObject({ value: 4, sample: 3 });
    expect(card.compliance.value).toBe(50);
    // (75 + 50 + 90 + 80 + 50) / 5
    expect(card.score).toBe(69);
    expect(card.jobs).toBe(6);
  });

  it('scores quote accuracy by the gap either way and never below nothing', () => {
    expect(quoteAccuracyOf(200, 100)).toBe(50);
    expect(quoteAccuracyOf(100, 150)).toBe(50);
    expect(quoteAccuracyOf(100, 500)).toBe(0);
    expect(quoteAccuracyOf(0, 10)).toBe(0);
  });

  it('ranks by score, then preferred, then name, with unscored companies last and unranked', () => {
    const ranked = rankContractors([
      { name: 'Zed', score: 80, preferred: false },
      { name: 'Alpha', score: 80, preferred: false },
      { name: 'Pref', score: 80, preferred: true },
      { name: 'New', score: null, preferred: true },
      { name: 'Best', score: 95, preferred: false },
    ]);
    expect(ranked.map((item) => [item.name, item.rank])).toEqual([
      ['Best', 1],
      ['Pref', 2],
      ['Alpha', 3],
      ['Zed', 4],
      ['New', null],
    ]);
  });
});
