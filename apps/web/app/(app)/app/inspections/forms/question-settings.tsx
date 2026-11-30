'use client';

import { useState } from 'react';
import { Button, Field, TextInput } from '@fmstead/ui';
import {
  INSPECTION_ACTION_PRIORITIES,
  INSPECTION_ITEM_KIND_LABELS,
  INSPECTION_ITEM_KINDS,
  inspectionItemAnswers,
  isNumberKind,
  isScoredKind,
  isValueKind,
  type InspectionActionPriority,
  type InspectionItem,
  type InspectionRule,
} from '@fmstead/shared';
import styles from '../inspections.module.css';
import { answerWord, triggersFor, withKind } from './form-model';

/** An earlier question that a later one can be shown or hidden by. */
export type ShowIfSource = Pick<InspectionItem, 'key' | 'label' | 'kind' | 'options' | 'allowNa'>;

const number = (text: string): number | undefined => {
  const trimmed = text.trim();
  return trimmed === '' || Number.isNaN(Number(trimmed)) ? undefined : Number(trimmed);
};

/** One choice per line. The text is kept as typed, so a new line can be started. */
function OptionsEditor({ options, onChange }: { options: string[]; onChange: (options: string[]) => void }) {
  const [text, setText] = useState(options.join('\n'));
  return (
    <Field label="Options, one per line" htmlFor="setting-options">
      <textarea
        id="setting-options"
        className={styles.textarea}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          onChange(
            event.target.value
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean),
          );
        }}
      />
    </Field>
  );
}

function RuleEditor({
  item,
  rule,
  index,
  onChange,
  onRemove,
}: {
  item: InspectionItem;
  rule: InspectionRule;
  index: number;
  onChange: (rule: InspectionRule) => void;
  onRemove: () => void;
}) {
  const id = `rule-${index}`;
  return (
    <div className={styles.ruleBox} role="group" aria-label={`Rule ${index + 1}`}>
      <Field label="When the answer is" htmlFor={`${id}-when`}>
        <select
          id={`${id}-when`}
          className={styles.control}
          value={rule.when}
          onChange={(event) => onChange({ ...rule, when: event.target.value })}
        >
          {[...new Set([rule.when, ...triggersFor(item)])].map((answer) => (
            <option key={answer} value={answer}>
              {answerWord(answer)}
              {triggersFor(item).includes(answer) ? '' : ' (no longer available)'}
            </option>
          ))}
        </select>
      </Field>
      <label className="row g2">
        <input
          type="checkbox"
          checked={rule.requirePhoto}
          onChange={(event) => onChange({ ...rule, requirePhoto: event.target.checked })}
        />{' '}
        Require a photo
      </label>
      <label className="row g2">
        <input
          type="checkbox"
          checked={rule.requireNote}
          onChange={(event) => onChange({ ...rule, requireNote: event.target.checked })}
        />{' '}
        Require a note
      </label>
      <label className="row g2">
        <input
          type="checkbox"
          checked={!!rule.raise}
          onChange={(event) => {
            const next = { ...rule };
            delete next.raise;
            onChange(event.target.checked ? { ...next, raise: { priority: 'medium' } } : next);
          }}
        />{' '}
        Raise an action
      </label>
      {rule.raise && (
        <div className="stack g2">
          <Field label="Priority" htmlFor={`${id}-priority`}>
            <select
              id={`${id}-priority`}
              className={styles.control}
              value={rule.raise.priority}
              onChange={(event) =>
                onChange({
                  ...rule,
                  raise: { ...rule.raise!, priority: event.target.value as InspectionActionPriority },
                })
              }
            >
              {INSPECTION_ACTION_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {priority.charAt(0).toUpperCase() + priority.slice(1)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Category (optional)" htmlFor={`${id}-category`}>
            <TextInput
              id={`${id}-category`}
              maxLength={60}
              value={rule.raise.category ?? ''}
              onChange={(event) => {
                const raise = { priority: rule.raise!.priority } as NonNullable<InspectionRule['raise']>;
                if (event.target.value.trim()) raise.category = event.target.value;
                onChange({ ...rule, raise });
              }}
            />
          </Field>
        </div>
      )}
      <label className="row g2">
        <input
          type="checkbox"
          checked={rule.notify}
          onChange={(event) => onChange({ ...rule, notify: event.target.checked })}
        />{' '}
        Notify the people who manage inspections
      </label>
      <div>
        <Button size="sm" variant="ghost" onClick={onRemove}>
          Remove rule {index + 1}
        </Button>
      </div>
    </div>
  );
}

/** The chosen question: its wording, type, range, scoring, show-if, logic and help text. */
export function QuestionSettings({
  item,
  earlier,
  onChange,
}: {
  item: InspectionItem;
  earlier: ShowIfSource[];
  onChange: (item: InspectionItem) => void;
}) {
  // Rules are kept when a choice or the range changes: one that no longer fits is shown as such, and the form says so on
  // saving, instead of the rule quietly disappearing while someone is still typing a new name for an option.
  const edit = (change: Partial<InspectionItem>) => onChange({ ...item, ...change });
  const sources = earlier.filter((question) => isValueKind(question.kind));
  const source = sources.find((question) => question.key === item.showIf?.key);
  const rules = item.rules ?? [];
  const used = new Set(rules.map((rule) => rule.when));
  // A new rule starts on the answer people most often want one for: a fail, a no, or a reading out of range.
  const unused = triggersFor(item).filter((answer) => !used.has(answer));
  const nextTrigger = ['fail', 'no', 'out_of_range'].find((answer) => unused.includes(answer)) ?? unused[0];

  return (
    <div className={styles.settings}>
      <Field label="Question" htmlFor="setting-label">
        <TextInput
          id="setting-label"
          maxLength={300}
          value={item.label}
          onChange={(event) => edit({ label: event.target.value })}
        />
      </Field>
      <Field label="Response type" htmlFor="setting-kind">
        <select
          id="setting-kind"
          className={styles.control}
          value={item.kind}
          onChange={(event) => onChange(withKind(item, event.target.value as InspectionItem['kind']))}
        >
          {INSPECTION_ITEM_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {INSPECTION_ITEM_KIND_LABELS[kind]}
            </option>
          ))}
        </select>
      </Field>
      {item.kind === 'choice' && (
        <OptionsEditor options={item.options ?? []} onChange={(options) => edit({ options })} />
      )}
      {isNumberKind(item.kind) && (
        <div className="stack g2">
          <div className={styles.answers}>
            <Field label="Lowest expected" htmlFor="setting-min">
              <TextInput
                id="setting-min"
                inputMode="decimal"
                defaultValue={item.min ?? ''}
                onChange={(event) => edit({ min: number(event.target.value) })}
              />
            </Field>
            <Field label="Highest expected" htmlFor="setting-max">
              <TextInput
                id="setting-max"
                inputMode="decimal"
                defaultValue={item.max ?? ''}
                onChange={(event) => edit({ max: number(event.target.value) })}
              />
            </Field>
            <Field label="Unit" htmlFor="setting-unit">
              <TextInput
                id="setting-unit"
                maxLength={12}
                value={item.unit ?? ''}
                onChange={(event) => edit({ unit: event.target.value.trim() ? event.target.value : undefined })}
              />
            </Field>
          </div>
          <small className="muted">A reading outside the range is still recorded. It only sets off a rule.</small>
        </div>
      )}
      <label className="row g2">
        <input type="checkbox" checked={item.required} onChange={(event) => edit({ required: event.target.checked })} />{' '}
        Required
      </label>
      {(item.kind === 'pass_fail' || item.kind === 'yes_no') && (
        <>
          <label className="row g2">
            <input
              type="checkbox"
              checked={item.allowNa}
              onChange={(event) => edit({ allowNa: event.target.checked })}
            />{' '}
            Allow not applicable
          </label>
          <label className="row g2">
            <input
              type="checkbox"
              checked={item.evidenceOnFail}
              onChange={(event) => edit({ evidenceOnFail: event.target.checked })}
            />{' '}
            Note needed on a fail
          </label>
        </>
      )}
      {isScoredKind(item.kind) && (
        <Field label="Scoring weight" htmlFor="setting-weight">
          <TextInput
            id="setting-weight"
            inputMode="numeric"
            defaultValue={String(item.weight)}
            onChange={(event) => {
              // Only a number changes the weight, so the box can be cleared and a new one typed.
              const typed = number(event.target.value);
              if (typed !== undefined) edit({ weight: Math.min(100, Math.max(1, Math.round(typed))) });
            }}
            onBlur={(event) => {
              event.target.value = String(item.weight);
            }}
          />
        </Field>
      )}

      <div className="stack g2">
        <h3 className="medium">Show only if</h3>
        {sources.length === 0 && !item.showIf ? (
          <small className="muted">
            An earlier pass or fail, yes or no, or multiple choice question can decide whether this one is shown.
          </small>
        ) : (
          <>
            <Field label="Earlier question" htmlFor="setting-showif-key">
              <select
                id="setting-showif-key"
                className={styles.control}
                value={item.showIf?.key ?? ''}
                onChange={(event) => {
                  const key = event.target.value;
                  const chosen = sources.find((question) => question.key === key);
                  const next = { ...item };
                  delete next.showIf;
                  onChange(
                    chosen ? { ...next, showIf: { key, equals: inspectionItemAnswers(chosen)[0] ?? '' } } : next,
                  );
                }}
              >
                <option value="">Always shown</option>
                {sources.map((question) => (
                  <option key={question.key} value={question.key}>
                    {question.label || 'Untitled question'}
                  </option>
                ))}
              </select>
            </Field>
            {source && item.showIf && (
              <Field label="Is answered" htmlFor="setting-showif-equals">
                <select
                  id="setting-showif-equals"
                  className={styles.control}
                  value={item.showIf.equals}
                  onChange={(event) =>
                    onChange({ ...item, showIf: { key: item.showIf!.key, equals: event.target.value } })
                  }
                >
                  {inspectionItemAnswers(source).map((answer) => (
                    <option key={answer} value={answer}>
                      {answerWord(answer)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </>
        )}
      </div>

      <div className="stack g2">
        <h3 className="medium">Logic</h3>
        {rules.map((rule, index) => (
          <RuleEditor
            key={index}
            item={item}
            rule={rule}
            index={index}
            onChange={(next) => onChange({ ...item, rules: rules.map((one, i) => (i === index ? next : one)) })}
            onRemove={() => edit({ rules: rules.filter((_, i) => i !== index) })}
          />
        ))}
        {rules.length === 0 && <small className="muted">No rules. Every answer is accepted as it is.</small>}
        {isNumberKind(item.kind) && triggersFor(item).length === 0 && (
          <small className="muted">Set an expected range to add a rule for a reading outside it.</small>
        )}
        <div>
          <Button
            size="sm"
            disabled={!nextTrigger}
            onClick={() =>
              onChange({
                ...item,
                rules: [...rules, { when: nextTrigger!, requirePhoto: false, requireNote: true, notify: false }],
              })
            }
          >
            Add rule
          </Button>
        </div>
      </div>

      <Field label="Help text for the inspector" htmlFor="setting-guidance">
        <textarea
          id="setting-guidance"
          className={styles.textarea}
          maxLength={500}
          value={item.guidance ?? ''}
          onChange={(event) => edit({ guidance: event.target.value.trim() ? event.target.value : undefined })}
        />
      </Field>
    </div>
  );
}
