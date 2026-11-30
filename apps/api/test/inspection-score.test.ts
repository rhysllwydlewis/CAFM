import { describe, expect, it } from 'vitest';
import {
  inspectionTemplateSchema,
  saveInspectionAnswersSchema,
  scoreInspection,
  type InspectionSection,
} from '@fmstead/shared';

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

describe('form questions beyond pass or fail', () => {
  const numberItem = item('temp', { kind: 'temperature', min: 5, max: 20, unit: '°C', required: true });
  const form = (items: unknown[]) => ({ name: 'F', scoring: 'pass_fail', sections: [{ title: 'S', items }] });

  it('accepts the new kinds, with options, a range, a show-if and rules', () => {
    const parsed = inspectionTemplateSchema.safeParse(
      form([
        item('doors', {
          rules: [
            { when: 'fail', requirePhoto: true, raise: { priority: 'high', category: 'Fire doors' }, notify: true },
          ],
        }),
        item('photo', { kind: 'photo', showIf: { key: 'doors', equals: 'fail' } }),
        item('colour', { kind: 'choice', options: ['Red', 'Green'], rules: [{ when: 'Red', requireNote: true }] }),
        numberItem,
        item('when', { kind: 'date' }),
        item('sig', { kind: 'signature' }),
        item('tag', { kind: 'asset_scan' }),
      ]),
    );
    expect(parsed.success).toBe(true);
  });

  it.each([
    ['a multiple choice question with one option', [item('c', { kind: 'choice', options: ['Only'] })]],
    ['options on a question that is not multiple choice', [item('c', { options: ['A', 'B'] })]],
    ['a range on a pass or fail question', [item('c', { min: 1 })]],
    ['a lowest value above the highest', [item('c', { kind: 'number', min: 5, max: 1 })]],
    ['a show-if that points at a later question', [item('a', { showIf: { key: 'b', equals: 'fail' } }), item('b')]],
    [
      'a show-if on a number question',
      [item('n', { kind: 'number' }), item('a', { showIf: { key: 'n', equals: '1' } })],
    ],
    [
      'a show-if for an answer the question cannot have',
      [item('a'), item('b', { showIf: { key: 'a', equals: 'yes' } })],
    ],
    ['a rule for an answer the question cannot have', [item('a', { rules: [{ when: 'yes', notify: true }] })]],
    ['a rule that does nothing', [item('a', { rules: [{ when: 'fail' }] })]],
    [
      'two rules for the same answer',
      [
        item('a', {
          rules: [
            { when: 'fail', notify: true },
            { when: 'fail', requireNote: true },
          ],
        }),
      ],
    ],
    ['a reading rule with no range', [item('n', { kind: 'number', rules: [{ when: 'out_of_range', notify: true }] })]],
  ])('refuses %s', (_name, items) => {
    expect(inspectionTemplateSchema.safeParse(form(items)).success).toBe(false);
  });

  it('says in plain words that a multiple choice question needs two options, once', () => {
    const parsed = inspectionTemplateSchema.safeParse(form([item('c', { kind: 'choice', options: ['Only'] })]));
    expect(parsed.success).toBe(false);
    const messages = parsed.error?.issues.map((issue) => issue.message) ?? [];
    expect(messages).toEqual(['Give a multiple choice question at least two options.']);
  });

  it('skips a hidden question, even a required one, and asks for it when it shows', () => {
    const sections: InspectionSection[] = [
      { title: 'S', items: [item('doors'), item('why', { kind: 'text', showIf: { key: 'doors', equals: 'fail' } })] },
    ];
    expect(scoreInspection(sections, [{ key: 'doors', value: 'pass' }], 'pass_fail', 80).missing).toEqual([]);
    expect(scoreInspection(sections, [{ key: 'doors', value: 'fail' }], 'pass_fail', 80).missing).toEqual(['why']);
    // An answer left over on a question that is hidden again does not count.
    const stale = scoreInspection(
      sections,
      [
        { key: 'doors', value: 'pass' },
        { key: 'why', note: 'x' },
      ],
      'pass_fail',
      80,
    );
    expect(stale.counted).toBe(1);
  });

  it('asks for the photo and note a rule needs, and reports the rules that fired', () => {
    const sections: InspectionSection[] = [
      {
        title: 'S',
        items: [
          item('doors', {
            rules: [{ when: 'fail', requirePhoto: true, requireNote: true, raise: { priority: 'urgent' } }],
          }),
        ],
      },
    ];
    const bare = scoreInspection(sections, [{ key: 'doors', value: 'fail' }], 'pass_fail', 80);
    expect(bare.missing).toEqual(['doors']);
    expect(bare.ruled).toHaveLength(1);
    const noted = scoreInspection(
      sections,
      [{ key: 'doors', value: 'fail', note: 'Sticks' }],
      'pass_fail',
      80,
      new Set(['doors']),
    );
    expect(noted.missing).toEqual([]);
    expect(noted.ruled[0]?.rule.raise?.priority).toBe('urgent');
    // A pass sets off nothing.
    expect(scoreInspection(sections, [{ key: 'doors', value: 'pass' }], 'pass_fail', 80).ruled).toEqual([]);
  });

  it('flags a reading outside its range without blocking it, and does not score it', () => {
    const sections: InspectionSection[] = [
      {
        title: 'S',
        items: [
          { ...numberItem, rules: [{ when: 'out_of_range', requireNote: true, notify: true, requirePhoto: false }] },
        ],
      },
    ];
    const inside = scoreInspection(sections, [{ key: 'temp', number: 12 }], 'pass_fail', 80);
    expect(inside).toMatchObject({ ruled: [], missing: [], outcome: 'not_scored' });
    const outside = scoreInspection(sections, [{ key: 'temp', number: 30 }], 'pass_fail', 80);
    expect(outside.ruled.map((hit) => hit.key)).toEqual(['temp']);
    expect(outside.missing).toEqual(['temp']);
  });

  it('counts a photo or signature as answered only once a file is kept, and a choice or date by its answer', () => {
    const sections: InspectionSection[] = [
      {
        title: 'S',
        items: [
          item('p', { kind: 'photo' }),
          item('c', { kind: 'choice', options: ['A', 'B'] }),
          item('d', { kind: 'date' }),
        ],
      },
    ];
    expect(scoreInspection(sections, [], 'none', 80).missing).toEqual(['p', 'c', 'd']);
    const done = scoreInspection(
      sections,
      [
        { key: 'c', value: 'A' },
        { key: 'd', note: '2026-12-01' },
      ],
      'none',
      80,
      new Set(['p']),
    );
    expect(done.missing).toEqual([]);
  });
});
