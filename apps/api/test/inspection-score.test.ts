import { describe, expect, it } from 'vitest';
import { saveInspectionAnswersSchema, scoreInspection, type InspectionSection } from '@fmstead/shared';

const item = (key: string, extra: Record<string, unknown> = {}) => ({
  key,
  label: key,
  kind: 'pass_fail' as const,
  required: true,
  weight: 1,
  allowNa: true,
  evidenceOnFail: false,
  ...extra,
});
const sections: InspectionSection[] = [
  {
    title: 'Fire',
    items: [item('exits', { weight: 3 }), item('alarm'), item('notes', { kind: 'text', required: false })],
  },
];

describe('scoreInspection', () => {
  it('compares the pass mark before rounding the reported percentage', () => {
    const wide: InspectionSection[] = [{ title: 'A', items: [item('a', { weight: 799 }), item('b', { weight: 200 })] }];
    const result = scoreInspection(
      wide,
      [
        { key: 'a', value: 'pass' },
        { key: 'b', value: 'fail' },
      ],
      'score',
      80,
    );
    expect(result).toMatchObject({ percent: 80, outcome: 'fail' });
  });

  it('passes a pass-or-fail form only when nothing failed', () => {
    const ok = scoreInspection(
      sections,
      [
        { key: 'exits', value: 'pass' },
        { key: 'alarm', value: 'pass' },
      ],
      'pass_fail',
      80,
    );
    expect(ok).toMatchObject({ outcome: 'pass', percent: 100, missing: [], failed: [] });
    const bad = scoreInspection(
      sections,
      [
        { key: 'exits', value: 'pass' },
        { key: 'alarm', value: 'fail' },
      ],
      'pass_fail',
      80,
    );
    expect(bad).toMatchObject({ outcome: 'fail', failed: ['alarm'] });
  });

  it('weights points and compares them with the pass mark', () => {
    const answers = [
      { key: 'exits', value: 'pass' as const },
      { key: 'alarm', value: 'fail' as const },
    ];
    expect(scoreInspection(sections, answers, 'score', 75)).toMatchObject({ percent: 75, outcome: 'pass' });
    expect(scoreInspection(sections, answers, 'score', 76)).toMatchObject({ outcome: 'fail' });
  });

  it('leaves not applicable questions out and reports unanswered required ones', () => {
    const result = scoreInspection(sections, [{ key: 'exits', value: 'na' }], 'score', 80);
    expect(result.missing).toEqual(['alarm']);
    expect(result.possible).toBe(0);
    expect(result.outcome).toBe('not_scored');
  });

  it('asks for a note on a failed question that needs evidence', () => {
    const form = [{ title: 'A', items: [item('leak', { evidenceOnFail: true })] }];
    expect(scoreInspection(form, [{ key: 'leak', value: 'fail' }], 'pass_fail', 80).missing).toEqual(['leak']);
    expect(scoreInspection(form, [{ key: 'leak', value: 'fail', note: 'Photo 1' }], 'pass_fail', 80).missing).toEqual(
      [],
    );
  });

  it('does not score a form marked none', () => {
    expect(
      scoreInspection(
        sections,
        [
          { key: 'exits', value: 'pass' },
          { key: 'alarm', value: 'pass' },
        ],
        'none',
        80,
      ).outcome,
    ).toBe('not_scored');
  });
});

describe('saveInspectionAnswersSchema', () => {
  it('refuses a number the database column cannot hold', () => {
    const save = (number: number) =>
      saveInspectionAnswersSchema.safeParse({ version: 1, answers: [{ key: 'count', number }] });
    expect(save(4.5).success).toBe(true);
    expect(save(1e15).success).toBe(false);
    expect(save(-1e15).success).toBe(false);
  });
});
