import {
  inspectionItemAnswers,
  isNumberKind,
  type InspectionItem,
  type InspectionItemKind,
  type InspectionRule,
  type InspectionSection,
} from '@fmstead/shared';

/** The answers' words, for a rule's "when" and a show-if's "equals". */
const ANSWER_WORDS: Record<string, string> = {
  pass: 'Pass',
  fail: 'Fail',
  na: 'Not applicable',
  yes: 'Yes',
  no: 'No',
  out_of_range: 'Outside the expected range',
};
export const answerWord = (answer: string) => ANSWER_WORDS[answer] ?? answer;

export function blankItem(kind: InspectionItemKind, key: string): InspectionItem {
  return {
    key,
    label: '',
    kind,
    required: true,
    weight: 1,
    allowNa: true,
    evidenceOnFail: false,
    ...(kind === 'choice' ? { options: ['Option 1', 'Option 2'] } : {}),
    ...(kind === 'temperature' ? { unit: '°C' } : {}),
  };
}

/** The answers a rule on this question can look for: its choices, or a reading outside its range. */
export function triggersFor(item: InspectionItem): string[] {
  if (isNumberKind(item.kind)) return item.min !== undefined || item.max !== undefined ? ['out_of_range'] : [];
  return inspectionItemAnswers(item);
}

/** Keeps only the rules a question can still have, after its kind, choices, range or N/A changed. */
export function pruneRules(item: InspectionItem): InspectionItem {
  const allowed = triggersFor(item);
  const rules = (item.rules ?? []).filter((rule) => allowed.includes(rule.when));
  const next: InspectionItem = { ...item, rules };
  if (!rules.length) delete next.rules;
  return next;
}

/** Changes a question's kind, dropping what the new kind can't have. */
export function withKind(item: InspectionItem, kind: InspectionItemKind): InspectionItem {
  const next: InspectionItem = { ...item, kind };
  delete next.options;
  delete next.min;
  delete next.max;
  delete next.unit;
  if (kind === 'choice') next.options = item.options ?? ['Option 1', 'Option 2'];
  if (isNumberKind(kind)) {
    // A reading keeps its range and unit when it only changes between number and temperature.
    if (isNumberKind(item.kind)) {
      if (item.min !== undefined) next.min = item.min;
      if (item.max !== undefined) next.max = item.max;
      if (item.unit) next.unit = item.unit;
    }
    if (kind === 'temperature' && !next.unit) next.unit = '°C';
  }
  return pruneRules(next);
}

/** A question's key is given when it is added and never changes, so answers keep pointing at it whatever the wording becomes. */
export function newKey(taken: Set<string>): string {
  const base = 'question';
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
  return key;
}

/** What one rule does, in a few words, as shown under the question: "photo required + raise urgent action". */
export function ruleSummary(rule: InspectionRule): string {
  const parts = [
    rule.requirePhoto && 'photo required',
    rule.requireNote && 'note required',
    rule.raise && `raise ${rule.raise.priority} action${rule.raise.category ? ` (${rule.raise.category})` : ''}`,
    rule.notify && 'notify managers',
  ].filter(Boolean);
  return `On ${answerWord(rule.when).toLowerCase()}: ${parts.join(' + ')}`;
}

/** The lines under a question in the form: its show-if and each rule. */
export function itemSummary(item: InspectionItem, labelOf: (key: string) => string): string[] {
  return [
    ...(item.showIf
      ? [`Shown only if "${labelOf(item.showIf.key)}" is ${answerWord(item.showIf.equals).toLowerCase()}`]
      : []),
    ...(item.rules ?? []).map(ruleSummary),
  ];
}

/**
 * Drops a show-if whose question is no longer earlier in the form, as happens when that question is removed or moved
 * below the one that depends on it. Otherwise the form could not be saved and nothing on screen would say why.
 */
export function tidyShowIfs(sections: InspectionSection[]): InspectionSection[] {
  const earlier = new Set<string>();
  return sections.map((section) => ({
    ...section,
    items: section.items.map((item) => {
      let next = item;
      if (item.showIf && !earlier.has(item.showIf.key)) {
        next = { ...item };
        delete next.showIf;
      }
      earlier.add(item.key);
      return next;
    }),
  }));
}
