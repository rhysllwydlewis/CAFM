'use client';

import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Checkbox, TextInput } from '@fmstead/ui';
import {
  CONDITION_OPERATORS,
  automationRuleInput,
  validateAutomationRule,
  type Action,
  type AutomationEntityType,
  type AutomationTrigger,
  type Condition,
  type ConditionOperator,
} from '@fmstead/config-engine';
import { adminRead, adminWrite } from '@/lib/admin-client';
import styles from '../admin.module.css';
import type { SavedRule } from './page';

const ENTITY: Record<AutomationEntityType, string> = { work_order: 'Work order', request: 'Request' };
const TRIGGER: Record<AutomationTrigger, string> = {
  created: 'is created',
  updated: 'is edited',
  status_changed: 'changes status',
  sla_breached: 'misses a service level target',
};
const OPERATOR: Record<ConditionOperator, string> = {
  equals: 'is',
  not_equals: 'is not',
  in: 'is one of',
  not_in: 'is none of',
  contains: 'contains',
  greater_than: 'is more than',
  less_than: 'is less than',
  is_empty: 'is empty',
  is_not_empty: 'is not empty',
};
const ACTION: Record<Action['type'], string> = {
  set_field: 'Set the priority',
  notify: 'Tell the assignee',
  add_note: 'Add an internal note',
};

interface Run {
  id: string;
  mode: string;
  outcome: string;
  trigger: string;
  createdAt: string;
}
interface TestResult {
  outcome: string;
  reason?: string;
  conditions: { field: string; operator: string; held: boolean }[];
  actions: Action[];
}

type Draft = Omit<SavedRule, 'id' | 'version'> & { id?: string; version?: number };

const blank = (): Draft => ({
  name: 'New rule',
  entityType: 'work_order',
  trigger: 'created',
  match: 'all',
  conditions: [],
  actions: [{ type: 'add_note', text: 'Added by an automation rule.' }],
  enabled: false,
});

const ruleBody = (r: Draft) => ({
  name: r.name,
  entityType: r.entityType,
  trigger: r.trigger,
  match: r.match,
  conditions: r.conditions,
  actions: r.actions,
});

const asText = (v: Condition['value']) => (Array.isArray(v) ? v.join(', ') : v === null ? '' : String(v));

/** Reads what was typed for a condition value, as the operator needs it. */
function toValue(operator: ConditionOperator, text: string): Condition['value'] {
  if (operator === 'is_empty' || operator === 'is_not_empty') return null;
  if (operator === 'in' || operator === 'not_in')
    return text
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => (s !== '' && !Number.isNaN(Number(s)) ? Number(s) : s));
  if (operator === 'greater_than' || operator === 'less_than') return text.trim() === '' ? null : Number(text);
  if ((operator === 'equals' || operator === 'not_equals') && (text === 'true' || text === 'false'))
    return text === 'true';
  return text;
}

/** When, if, then: a rule is a trigger, conditions and actions in one column, as in the mockup. */
export function AutomationEditor({ initial }: { initial: SavedRule[] }) {
  const router = useRouter();
  const id = useId();
  const [rules, setRules] = useState(initial);
  const [draft, setDraft] = useState<Draft | undefined>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [runs, setRuns] = useState<Run[]>();
  const [sample, setSample] = useState('{\n  "priority": 1\n}');
  const [result, setResult] = useState<TestResult>();
  // What was typed in list values, kept as typed so a comma survives until the next entry.
  const [listText, setListText] = useState<Record<number, string>>({});
  const [saved, setSaved] = useState<string>();

  const parsed = draft ? automationRuleInput.safeParse(draft) : undefined;
  const problems = !parsed
    ? []
    : parsed.success
      ? validateAutomationRule(parsed.data)
      : [...new Set(parsed.error.issues.map((i) => i.message))];

  const dirty = !!draft?.id && saved !== JSON.stringify(ruleBody(draft));

  function edit(next: Draft) {
    setFeedback(undefined);
    setDraft(next);
  }

  function open(rule: SavedRule | undefined) {
    setDraft(rule ? JSON.parse(JSON.stringify(rule)) : blank());
    setListText({});
    setSaved(rule ? JSON.stringify(ruleBody(rule)) : undefined);
    setRuns(undefined);
    setResult(undefined);
    setFeedback(undefined);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setFeedback(undefined);
    try {
      await action();
      router.refresh();
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : 'Could not save your changes.', error: true });
    } finally {
      setBusy(false);
    }
  }

  const upsert = (saved: SavedRule) =>
    setRules((all) =>
      all.some((r) => r.id === saved.id) ? all.map((r) => (r.id === saved.id ? saved : r)) : [...all, saved],
    );

  const save = (enabled = draft!.enabled) =>
    run(async () => {
      const body = { ...(parsed!.success ? parsed!.data : draft), enabled };
      const saved = await adminWrite<SavedRule>(
        draft!.id ? `/config/automation/${draft!.id}` : '/config/automation',
        body,
        draft!.id ? 'PUT' : 'POST',
      );
      if (!saved) return;
      // A new rule is made switched off, so switching it on is a second save.
      const final =
        enabled && !saved.enabled
          ? await adminWrite<SavedRule>(`/config/automation/${saved.id}`, { ...body, enabled }, 'PUT')
          : saved;
      upsert(final!);
      setDraft(JSON.parse(JSON.stringify(final)));
      setListText({});
      setSaved(JSON.stringify(ruleBody(final!)));
      setFeedback({
        text: `Saved as version ${final!.version}${final!.enabled ? ' and switched on' : ', switched off'}.`,
      });
    });

  const remove = () =>
    run(async () => {
      await adminWrite(`/config/automation/${draft!.id}`, undefined, 'DELETE');
      setRules((all) => all.filter((r) => r.id !== draft!.id));
      setDraft(undefined);
      setFeedback({ text: 'Rule deleted.' });
    });

  const loadRuns = () =>
    run(async () => {
      setRuns(await adminRead<Run[]>(`/config/automation/${draft!.id}/runs`));
    });

  const testRun = () =>
    run(async () => {
      let record: unknown;
      try {
        record = JSON.parse(sample);
      } catch {
        throw new Error('The sample record is not valid JSON.');
      }
      if (record === null || typeof record !== 'object' || Array.isArray(record))
        throw new Error('The sample record must be an object, such as {"priority": 1}.');
      const res = await adminWrite<TestResult>(`/config/automation/${draft!.id}/test`, { record });
      setResult(res ?? undefined);
      setRuns(undefined);
    });

  const patchCondition = (i: number, patch: Partial<Condition>) =>
    edit({ ...draft!, conditions: draft!.conditions.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const patchAction = (i: number, next: Action) =>
    edit({ ...draft!, actions: draft!.actions.map((a, j) => (j === i ? next : a)) });

  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <div className="card-h">
        <h2 className="card-t" id={`${id}-title`}>
          Automation rules
        </h2>
        <Button type="button" variant="primary" onClick={() => open(undefined)} disabled={busy}>
          New rule
        </Button>
      </div>
      <div className="card-b stack g3">
        <p className="muted">
          A rule does something when a record changes: when it happens, if the record looks a certain way, then do this.
          New rules start switched off. A rule never runs twice in a chain, chains stop after 3 rules, and a rule runs
          at most 5 times an hour on one record.
        </p>
        {feedback && (
          <div
            className={feedback.error ? 'callout danger' : 'callout success'}
            role={feedback.error ? 'alert' : 'status'}
          >
            {feedback.text}
          </div>
        )}

        <div className={styles.tableWrap} role="region" aria-label="Rules" tabIndex={0}>
          <table className="tbl">
            <caption className="sr-only">Automation rules</caption>
            <thead>
              <tr>
                <th scope="col">Rule</th>
                <th scope="col">When</th>
                <th scope="col">State</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rules.length === 0 && (
                <tr>
                  <td colSpan={4} className="muted">
                    No rules yet.
                  </td>
                </tr>
              )}
              {rules.map((r) => (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  <td>
                    {ENTITY[r.entityType]} {TRIGGER[r.trigger]}
                  </td>
                  <td>{r.enabled ? 'On' : 'Off'}</td>
                  <td>
                    <Button
                      type="button"
                      size="sm"
                      aria-label={`Open ${r.name}`}
                      onClick={() => open(r)}
                      disabled={busy}
                    >
                      Open
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {draft && (
          <div className="stack g3" role="group" aria-label={`Rule: ${draft.name}`}>
            <div className={styles.ruleRow}>
              <label className="stack g1">
                <span>Name</span>
                <TextInput
                  value={draft.name}
                  maxLength={80}
                  onChange={(e) => edit({ ...draft, name: e.target.value })}
                />
              </label>
            </div>

            <div className={`callout info ${styles.ruleBox}`}>
              <b>When</b>
              <div className={styles.ruleRow}>
                <select
                  className={styles.control}
                  aria-label="Record type"
                  value={draft.entityType}
                  disabled={!!draft.id}
                  onChange={(e) =>
                    edit({
                      ...draft,
                      entityType: e.target.value as AutomationEntityType,
                      trigger: draft.trigger === 'sla_breached' ? 'created' : draft.trigger,
                      actions: draft.actions.filter((a) => a.type !== 'set_field'),
                    })
                  }
                >
                  {(Object.keys(ENTITY) as AutomationEntityType[]).map((t) => (
                    <option key={t} value={t}>
                      {ENTITY[t]}
                    </option>
                  ))}
                </select>
                <select
                  className={styles.control}
                  aria-label="Trigger"
                  value={draft.trigger}
                  onChange={(e) => edit({ ...draft, trigger: e.target.value as AutomationTrigger })}
                >
                  {(Object.keys(TRIGGER) as AutomationTrigger[])
                    .filter((t) => t !== 'sla_breached' || draft.entityType === 'work_order')
                    .map((t) => (
                      <option key={t} value={t}>
                        {TRIGGER[t]}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className={`callout info ${styles.ruleBox}`}>
              <b>If</b>
              <div className={styles.ruleRow}>
                <select
                  className={styles.control}
                  aria-label="Match"
                  value={draft.match}
                  onChange={(e) => edit({ ...draft, match: e.target.value as 'all' | 'any' })}
                >
                  <option value="all">All of these are true</option>
                  <option value="any">Any of these is true</option>
                </select>
              </div>
              {draft.conditions.map((c, i) => (
                <div className={styles.ruleRow} key={i}>
                  <TextInput
                    aria-label={`Field for condition ${i + 1}`}
                    placeholder="priority or custom.floor"
                    value={c.field}
                    onChange={(e) => patchCondition(i, { field: e.target.value })}
                  />
                  <select
                    className={styles.control}
                    aria-label={`Operator for condition ${i + 1}`}
                    value={c.operator}
                    onChange={(e) => {
                      const operator = e.target.value as ConditionOperator;
                      setListText((t) => ({ ...t, [i]: asText(c.value) }));
                      patchCondition(i, { operator, value: toValue(operator, asText(c.value)) });
                    }}
                  >
                    {CONDITION_OPERATORS.map((o) => (
                      <option key={o} value={o}>
                        {OPERATOR[o]}
                      </option>
                    ))}
                  </select>
                  {c.operator !== 'is_empty' && c.operator !== 'is_not_empty' && (
                    <TextInput
                      aria-label={`Value for condition ${i + 1}`}
                      value={listText[i] ?? asText(c.value)}
                      onChange={(e) => {
                        setListText((t) => ({ ...t, [i]: e.target.value }));
                        patchCondition(i, { value: toValue(c.operator, e.target.value) });
                      }}
                    />
                  )}
                  <Button
                    type="button"
                    size="sm"
                    aria-label={`Remove condition ${i + 1}`}
                    onClick={() => {
                      setListText({});
                      edit({ ...draft, conditions: draft.conditions.filter((_, j) => j !== i) });
                    }}
                  >
                    Remove
                  </Button>
                </div>
              ))}
              <div>
                <Button
                  type="button"
                  size="sm"
                  disabled={draft.conditions.length >= 20}
                  onClick={() =>
                    edit({
                      ...draft,
                      conditions: [...draft.conditions, { field: 'priority', operator: 'equals', value: 1 }],
                    })
                  }
                >
                  Add condition
                </Button>
              </div>
            </div>

            <div className={`callout info ${styles.ruleBox}`}>
              <b>Then</b>
              {draft.actions.map((a, i) => (
                <div className={styles.ruleRow} key={i}>
                  <select
                    className={styles.control}
                    aria-label={`Action ${i + 1}`}
                    value={a.type}
                    onChange={(e) => {
                      const type = e.target.value as Action['type'];
                      patchAction(
                        i,
                        type === 'set_field'
                          ? { type, field: 'priority', value: 1 }
                          : type === 'notify'
                            ? { type, recipients: [], message: 'A rule needs your attention.' }
                            : { type, text: 'Added by an automation rule.' },
                      );
                    }}
                  >
                    {(Object.keys(ACTION) as Action['type'][]).map((t) => (
                      <option key={t} value={t}>
                        {ACTION[t]}
                      </option>
                    ))}
                  </select>
                  {a.type === 'set_field' && a.field !== 'priority' && (
                    <span className="muted">Set {a.field} (made through the API; kept as it is)</span>
                  )}
                  {a.type === 'set_field' && a.field === 'priority' && (
                    <select
                      className={styles.control}
                      aria-label={`Priority for action ${i + 1}`}
                      value={String(a.value)}
                      onChange={(e) =>
                        patchAction(i, { type: 'set_field', field: 'priority', value: Number(e.target.value) })
                      }
                    >
                      {[1, 2, 3, 4].map((p) => (
                        <option key={p} value={p}>
                          P{p}
                        </option>
                      ))}
                    </select>
                  )}
                  {a.type === 'notify' && a.recipients.length > 0 && (
                    <span className="muted">Tells {a.recipients.length} named people (made through the API)</span>
                  )}
                  {a.type === 'notify' && (
                    <TextInput
                      aria-label={`Message for action ${i + 1}`}
                      value={a.message}
                      maxLength={500}
                      onChange={(e) => patchAction(i, { ...a, message: e.target.value })}
                    />
                  )}
                  {a.type === 'add_note' && (
                    <TextInput
                      aria-label={`Note for action ${i + 1}`}
                      value={a.text}
                      maxLength={1000}
                      onChange={(e) => patchAction(i, { ...a, text: e.target.value })}
                    />
                  )}
                  <Button
                    type="button"
                    size="sm"
                    aria-label={`Remove action ${i + 1}`}
                    disabled={draft.actions.length === 1}
                    onClick={() => edit({ ...draft, actions: draft.actions.filter((_, j) => j !== i) })}
                  >
                    Remove
                  </Button>
                </div>
              ))}
              <div>
                <Button
                  type="button"
                  size="sm"
                  disabled={draft.actions.length >= 10}
                  onClick={() =>
                    edit({
                      ...draft,
                      actions: [...draft.actions, { type: 'add_note', text: 'Added by an automation rule.' }],
                    })
                  }
                >
                  Add action
                </Button>
              </div>
            </div>

            <Checkbox
              label="Switched on"
              checked={draft.enabled}
              onChange={(e) => edit({ ...draft, enabled: e.target.checked })}
            />

            {problems.length > 0 && (
              <div className="callout danger" role="alert">
                <b>{problems.length === 1 ? '1 problem.' : `${problems.length} problems.`}</b> Fix{' '}
                {problems.length === 1 ? 'it' : 'them'} before you save.
                <ul>
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="row g2">
              <Button type="button" variant="primary" disabled={busy || problems.length > 0} onClick={() => save()}>
                Save rule
              </Button>
              {draft.id && (
                <>
                  <Button type="button" onClick={loadRuns} disabled={busy}>
                    Run history
                  </Button>
                  <Button type="button" onClick={remove} disabled={busy}>
                    Delete rule
                  </Button>
                </>
              )}
            </div>

            {draft.id && (
              <div className="stack g2">
                <label className="stack g1">
                  <span>Test run: a sample record, as JSON (nothing is changed or sent)</span>
                  <textarea
                    className={styles.control}
                    rows={4}
                    value={sample}
                    onChange={(e) => setSample(e.target.value)}
                  />
                </label>
                {dirty && <p className="muted">Save the rule first: a test run uses the saved version.</p>}
                <div>
                  <Button type="button" onClick={testRun} disabled={busy || dirty}>
                    Test run
                  </Button>
                </div>
                {result && (
                  <div className="callout info" role="status">
                    <b>{result.outcome === 'matched' ? 'The rule would run.' : 'The rule would not run.'}</b>
                    {result.reason && <p>{result.reason}</p>}
                    <ul>
                      {result.conditions.map((c, i) => (
                        <li key={i}>
                          {c.field} {OPERATOR[c.operator as ConditionOperator] ?? c.operator}:{' '}
                          {c.held ? 'held' : 'did not hold'}
                        </li>
                      ))}
                      {result.actions.map((a, i) => (
                        <li key={`a${i}`}>Would: {ACTION[a.type]}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {runs && (
              <div className={styles.tableWrap} role="region" aria-label="Run history" tabIndex={0}>
                <table className="tbl">
                  <caption className="sr-only">Run history</caption>
                  <thead>
                    <tr>
                      <th scope="col">When</th>
                      <th scope="col">Kind</th>
                      <th scope="col">Outcome</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.length === 0 && (
                      <tr>
                        <td colSpan={3} className="muted">
                          This rule has not run yet.
                        </td>
                      </tr>
                    )}
                    {runs.map((r) => (
                      <tr key={r.id}>
                        <td>{new Date(r.createdAt).toLocaleString('en-GB', { timeZone: 'Europe/London' })}</td>
                        <td>{r.mode === 'test' ? 'Test' : 'Live'}</td>
                        <td>{r.outcome.replace(/_/g, ' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
