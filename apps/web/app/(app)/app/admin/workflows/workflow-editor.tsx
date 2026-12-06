'use client';

import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Checkbox, TextInput } from '@fmstead/ui';
import { validateWorkflow, workflowInput, STATE_CATEGORIES, type StateCategory } from '@fmstead/config-engine';
import type { BuiltInWorkflow, BuiltInWorkflowType } from '@fmstead/shared';
import { adminRead, adminWrite } from '@/lib/admin-client';
import styles from '../admin.module.css';
import type { SavedWorkflow } from './page';

const TYPE_LABELS: Record<BuiltInWorkflowType, string> = { work_order: 'Work orders', request: 'Requests' };
const CATEGORY_LABELS: Record<StateCategory, string> = {
  open: 'Open',
  active: 'In progress',
  paused: 'Paused',
  done: 'Done',
  cancelled: 'Cancelled',
};

/** Who can make a move. An empty list means whoever manages the record. */
const WHO: Record<BuiltInWorkflowType, { label: string; permissions: string[] }[]> = {
  work_order: [
    { label: 'Anyone who can edit or close work orders', permissions: [] },
    { label: 'Edit work orders', permissions: ['work_orders.edit'] },
    { label: 'Edit or close work orders', permissions: ['work_orders.edit', 'work_orders.close'] },
  ],
  request: [
    { label: 'Anyone who can triage requests', permissions: [] },
    { label: 'Triage requests', permissions: ['requests.manage'] },
  ],
};

interface Version {
  version: number;
  createdAt: string;
}

type Initial = Record<BuiltInWorkflowType, { saved: SavedWorkflow | null; standard: BuiltInWorkflow }>;

const clone = (w: BuiltInWorkflow): BuiltInWorkflow => JSON.parse(JSON.stringify(w)) as BuiltInWorkflow;
const sameWho = (a: string[], b: string[]) => a.length === b.length && a.every((k) => b.includes(k));

/** Statuses and moves for work orders and requests, saved as a new version each time. */
export function WorkflowEditor({ initial }: { initial: Initial }) {
  const router = useRouter();
  const id = useId();
  const [type, setType] = useState<BuiltInWorkflowType>('work_order');
  const [drafts, setDrafts] = useState<Record<BuiltInWorkflowType, BuiltInWorkflow>>({
    work_order: clone(initial.work_order.saved ?? initial.work_order.standard),
    request: clone(initial.request.saved ?? initial.request.standard),
  });
  const [versions, setVersions] = useState<Version[]>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const saved = initial[type].saved;
  const draft = drafts[type];
  // Built-in statuses keep their meaning for clocks and reports, so only added ones can change what they count as.
  const builtInKeys = new Set(initial[type].standard.states.map((s) => s.key));
  const label = (key: string) => draft.states.find((s) => s.key === key)?.label ?? key;

  const parsed = workflowInput.safeParse(draft);
  const problems = parsed.success
    ? validateWorkflow(parsed.data)
    : [...new Set(parsed.error.issues.map((i) => i.message))];

  function change(next: BuiltInWorkflow) {
    setFeedback(undefined);
    setDrafts({ ...drafts, [type]: next });
  }
  const renumber = (states: BuiltInWorkflow['states']) => states.map((s, position) => ({ ...s, position }));

  function moveState(index: number, by: -1 | 1) {
    const states = [...draft.states];
    const to = index + by;
    if (to < 0 || to >= states.length) return;
    [states[index], states[to]] = [states[to]!, states[index]!];
    change({ ...draft, states: renumber(states) });
  }

  function addState() {
    // A key never used before, so a removed status's records can't pick up a new status by accident.
    let n = Date.now() % 1_000_000;
    while (draft.states.some((s) => s.key === `status_${n}`)) n += 1;
    change({
      ...draft,
      states: renumber([
        ...draft.states,
        {
          key: `status_${n}`,
          label: `New status ${draft.states.length + 1}`,
          category: 'active',
          initial: false,
          position: 0,
        },
      ]),
    });
  }

  function renameState(index: number, text: string) {
    const states = draft.states.map((s, i) => (i === index ? { ...s, label: text } : s));
    change({ ...draft, states });
  }

  function removeState(key: string) {
    change({
      ...draft,
      states: renumber(draft.states.filter((s) => s.key !== key)),
      transitions: draft.transitions.filter((t) => t.from !== key && t.to !== key),
    });
  }

  function addMove() {
    const [from, to] = [draft.states[0]?.key ?? '', draft.states[1]?.key ?? ''];
    change({
      ...draft,
      transitions: [
        ...draft.transitions,
        { from, to, label: label(to), permissions: [], requiredFields: [], requireReason: false },
      ],
    });
  }

  function patchMove(index: number, patch: Partial<BuiltInWorkflow['transitions'][number]>) {
    change({ ...draft, transitions: draft.transitions.map((t, i) => (i === index ? { ...t, ...patch } : t)) });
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

  const save = () =>
    run(async () => {
      const result = await adminWrite<SavedWorkflow>(
        `/config/workflows/${type}`,
        parsed.success ? parsed.data : draft,
        'PUT',
      );
      if (result) setDrafts({ ...drafts, [type]: clone(result) });
      setVersions(undefined);
      setFeedback({
        text: `${TYPE_LABELS[type]} workflow saved as version ${result?.version ?? ''}.`.replace(' .', '.'),
      });
    });

  const loadVersions = () =>
    run(async () => {
      setVersions(await adminRead<Version[]>(`/config/workflows/${type}/versions`));
    });

  const rollback = (version: number) =>
    run(async () => {
      const result = await adminWrite<SavedWorkflow>(`/config/workflows/${type}/rollback`, { version });
      if (result) setDrafts({ ...drafts, [type]: clone(result) });
      setVersions(undefined);
      setFeedback({ text: `Put back version ${version} as a new version.` });
    });

  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <div className="card-h">
        <h2 className="card-t" id={`${id}-title`}>
          Statuses and moves
        </h2>
        <div className="row g2">
          {saved && (
            <Button type="button" onClick={loadVersions} disabled={busy}>
              Version history
            </Button>
          )}
          <Button type="button" variant="primary" onClick={save} disabled={busy || problems.length > 0}>
            Save workflow
          </Button>
        </div>
      </div>
      <div className="card-b stack g3">
        <p className="muted">
          Choose the statuses a record moves through, and who can move it. Each save is a new version you can put back.
        </p>
        <div role="group" aria-label="Record type" className="row g2">
          {(Object.keys(TYPE_LABELS) as BuiltInWorkflowType[]).map((t) => (
            <Button
              key={t}
              type="button"
              aria-pressed={t === type}
              disabled={busy}
              variant={t === type ? 'primary' : undefined}
              onClick={() => {
                setType(t);
                setVersions(undefined);
                setFeedback(undefined);
              }}
            >
              {TYPE_LABELS[t]}
            </Button>
          ))}
        </div>
        {!saved && (
          <div className="callout info" role="status">
            <b>Using the standard statuses.</b> Save to make them your own. Saving without changes keeps things as they
            are today.
          </div>
        )}
        {feedback && (
          <div
            className={feedback.error ? 'callout danger' : 'callout success'}
            role={feedback.error ? 'alert' : 'status'}
          >
            {feedback.text}
          </div>
        )}

        <div className={styles.tableWrap} role="region" aria-label="Statuses" tabIndex={0}>
          <table className="tbl">
            <caption className="sr-only">Statuses</caption>
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Status</th>
                <th scope="col">Counts as</th>
                <th scope="col">Starts here</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {draft.states.map((s, i) => (
                <tr key={s.key}>
                  <td>
                    <div className="row g1">
                      <Button
                        type="button"
                        size="sm"
                        aria-label={`Move ${s.label} up`}
                        disabled={i === 0}
                        onClick={() => moveState(i, -1)}
                      >
                        ↑
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        aria-label={`Move ${s.label} down`}
                        disabled={i === draft.states.length - 1}
                        onClick={() => moveState(i, 1)}
                      >
                        ↓
                      </Button>
                    </div>
                  </td>
                  <td>
                    <TextInput
                      aria-label={`Name of status ${s.key}`}
                      value={s.label}
                      maxLength={60}
                      onChange={(e) => renameState(i, e.target.value)}
                    />
                  </td>
                  <td>
                    <select
                      className={styles.control}
                      aria-label={`${s.label} counts as`}
                      disabled={builtInKeys.has(s.key)}
                      value={s.category}
                      onChange={(e) =>
                        change({
                          ...draft,
                          states: draft.states.map((x, j) =>
                            j === i ? { ...x, category: e.target.value as StateCategory } : x,
                          ),
                        })
                      }
                    >
                      {STATE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {CATEGORY_LABELS[c]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      type="radio"
                      name={`${id}-start`}
                      aria-label={`${s.label} is where new records start`}
                      checked={s.initial}
                      onChange={() =>
                        change({ ...draft, states: draft.states.map((x, j) => ({ ...x, initial: j === i })) })
                      }
                    />
                  </td>
                  <td>
                    <Button type="button" size="sm" onClick={() => removeState(s.key)} aria-label={`Remove ${s.label}`}>
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <Button type="button" onClick={addState} disabled={draft.states.length >= 30}>
            Add status
          </Button>
        </div>

        <div className={styles.tableWrap} role="region" aria-label="Moves" tabIndex={0}>
          <table className="tbl">
            <caption className="sr-only">Moves between statuses</caption>
            <thead>
              <tr>
                <th scope="col">From</th>
                <th scope="col">To</th>
                <th scope="col">Button label</th>
                <th scope="col">Who can move it</th>
                <th scope="col">Reason needed</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {draft.transitions.map((t, i) => {
                const options = WHO[type];
                const known = options.some((o) => sameWho(o.permissions, t.permissions));
                const name = `${label(t.from)} to ${label(t.to)}`;
                return (
                  <tr key={i}>
                    {(['from', 'to'] as const).map((side) => (
                      <td key={side}>
                        <select
                          className={styles.control}
                          aria-label={`${side === 'from' ? 'From' : 'To'} status for ${name}`}
                          value={t[side]}
                          onChange={(e) => patchMove(i, { [side]: e.target.value })}
                        >
                          {draft.states.map((s) => (
                            <option key={s.key} value={s.key}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    ))}
                    <td>
                      <TextInput
                        aria-label={`Button label for ${name}`}
                        value={t.label}
                        maxLength={60}
                        onChange={(e) => patchMove(i, { label: e.target.value })}
                      />
                    </td>
                    <td>
                      <select
                        className={styles.control}
                        aria-label={`Who can move ${name}`}
                        value={known ? options.findIndex((o) => sameWho(o.permissions, t.permissions)) : -1}
                        onChange={(e) =>
                          patchMove(i, { permissions: [...options[Number(e.target.value)]!.permissions] })
                        }
                      >
                        {!known && <option value={-1}>{t.permissions.join(', ')}</option>}
                        {options.map((o, n) => (
                          <option key={o.label} value={n}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <Checkbox
                        label="Ask for a reason"
                        checked={t.requireReason}
                        onChange={(e) => patchMove(i, { requireReason: e.target.checked })}
                      />
                    </td>
                    <td>
                      <Button
                        type="button"
                        size="sm"
                        aria-label={`Remove move ${name}`}
                        onClick={() => change({ ...draft, transitions: draft.transitions.filter((_, j) => j !== i) })}
                      >
                        Remove
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div>
          <Button type="button" onClick={addMove} disabled={draft.states.length < 2 || draft.transitions.length >= 200}>
            Add move
          </Button>
        </div>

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

        {versions && (
          <div className={styles.tableWrap} role="region" aria-label="Versions" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Saved versions</caption>
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col">Saved</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {versions.map((v) => (
                  <tr key={v.version}>
                    <td>v{v.version}</td>
                    <td>{new Date(v.createdAt).toLocaleString('en-GB', { timeZone: 'Europe/London' })}</td>
                    <td>
                      <Button type="button" size="sm" disabled={busy} onClick={() => rollback(v.version)}>
                        Put back
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
