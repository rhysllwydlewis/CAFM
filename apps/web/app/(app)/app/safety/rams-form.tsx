'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { RISK_LEVEL_LABELS, RISK_LEVELS, type Hazard, type RamsDetail } from '@fmstead/shared';
import { Button } from '@fmstead/ui';
import styles from './safety.module.css';

type Choice = { id: string; name: string };
type Row = { hazard: string; risk: Hazard['risk']; controls: string };

const emptyRow = (): Row => ({ hazard: '', risk: 'low', controls: '' });

/** Writes a new RAMS, or changes the draft version of one that exists. */
export function RamsForm({
  places,
  contractors,
  rams,
}: {
  places: Choice[];
  contractors: Choice[];
  /** Given when editing: the RAMS whose newest version is a draft. */
  rams?: RamsDetail;
}) {
  const router = useRouter();
  const draft = rams?.versions.find((v) => v.version === rams.latestVersion);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [rows, setRows] = useState<Row[]>(draft?.hazards.length ? draft.hazards.map((h) => ({ ...h })) : [emptyRow()]);
  // Steps and equipment are lists of separate items, so a comma or line break inside one is kept as it was written.
  const [steps, setSteps] = useState<string[]>(draft?.methodSteps.length ? [...draft.methodSteps] : ['']);
  const [ppe, setPpe] = useState<string[]>(draft?.ppe.length ? [...draft.ppe] : ['']);
  const locked = Boolean(rams?.approvedVersion);

  function change(index: number, patch: Partial<Row>) {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '').trim();
    const items = (list: string[]) => list.map((item) => item.trim()).filter(Boolean);
    const content = {
      activity: text('activity'),
      hazards: rows.filter((row) => row.hazard.trim() || row.controls.trim()),
      methodSteps: items(steps),
      ppe: items(ppe),
      emergency: text('emergency') || null,
      validUntil: text('validUntil') || null,
    };
    setBusy(true);
    setProblem('');
    let response: Response;
    try {
      response = await fetch(rams ? `/api/rams/${rams.id}/draft` : '/api/rams', {
        method: rams ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          rams
            ? { ...content, ...(locked ? {} : { title: text('title') }) }
            : {
                ...content,
                title: text('title'),
                contractorId: text('contractorId') || null,
                locationId: text('locationId') || null,
              },
        ),
      });
    } catch {
      setBusy(false);
      return setProblem('Could not save. Check your connection and try again.');
    }
    setBusy(false);
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const message = body?.message;
      return setProblem(Array.isArray(message) ? message.join(' ') : (message ?? 'Could not save. Try again.'));
    }
    router.push(`/app/safety/rams/${body.id}`);
    router.refresh();
  }

  return (
    <form
      className="card card-b stack g3"
      onSubmit={(event) => void submit(event)}
      aria-label={rams ? 'Edit the draft RAMS' : 'Write a RAMS'}
    >
      <div className={styles.form}>
        <label className="field">
          <span className="label">Title</span>
          <input
            className={styles.control}
            name="title"
            required
            maxLength={200}
            defaultValue={rams?.title}
            disabled={locked}
          />
        </label>
        {!rams && (
          <>
            <label className="field">
              <span className="label">Contractor (optional)</span>
              <select className={styles.control} name="contractorId" defaultValue="">
                <option value="">None</option>
                {contractors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="label">Place (optional)</span>
              <select className={styles.control} name="locationId" defaultValue="">
                <option value="">None</option>
                {places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <label className="field">
          <span className="label">Approval lapses on (optional)</span>
          <input className={styles.control} type="date" name="validUntil" defaultValue={draft?.validUntil ?? ''} />
        </label>
      </div>
      <label className="field">
        <span className="label">The activity</span>
        <textarea
          className={styles.control}
          name="activity"
          required
          maxLength={2000}
          rows={3}
          defaultValue={draft?.activity}
        />
      </label>

      <fieldset className="stack g2">
        <legend className="h3">Hazards and controls</legend>
        {rows.map((row, index) => (
          <div className={styles.form} key={index}>
            <label className="field">
              <span className="label">Hazard {index + 1}</span>
              <input
                className={styles.control}
                value={row.hazard}
                maxLength={300}
                onChange={(e) => change(index, { hazard: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">Risk with controls {index + 1}</span>
              <select
                className={styles.control}
                value={row.risk}
                onChange={(e) => change(index, { risk: e.target.value as Row['risk'] })}
              >
                {RISK_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {RISK_LEVEL_LABELS[level]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="label">Controls {index + 1}</span>
              <textarea
                className={styles.control}
                rows={2}
                value={row.controls}
                maxLength={1000}
                onChange={(e) => change(index, { controls: e.target.value })}
              />
            </label>
            {rows.length > 1 && (
              <div>
                <Button type="button" onClick={() => setRows((current) => current.filter((_, i) => i !== index))}>
                  Remove hazard {index + 1}
                </Button>
              </div>
            )}
          </div>
        ))}
        <div>
          <Button
            type="button"
            disabled={rows.length >= 50}
            onClick={() => setRows((current) => [...current, emptyRow()])}
          >
            Add a hazard
          </Button>
        </div>
      </fieldset>

      <fieldset className="stack g2">
        <legend className="h3">Method</legend>
        {steps.map((step, index) => (
          <div className="stack g2" key={index}>
            <label className="field">
              <span className="label">Step {index + 1}</span>
              <textarea
                className={styles.control}
                rows={2}
                maxLength={1000}
                value={step}
                onChange={(e) => setSteps((list) => list.map((s, i) => (i === index ? e.target.value : s)))}
              />
            </label>
            {steps.length > 1 && (
              <div>
                <Button type="button" onClick={() => setSteps((list) => list.filter((_, i) => i !== index))}>
                  Remove step {index + 1}
                </Button>
              </div>
            )}
          </div>
        ))}
        <div>
          <Button type="button" disabled={steps.length >= 60} onClick={() => setSteps((list) => [...list, ''])}>
            Add a step
          </Button>
        </div>
      </fieldset>
      <fieldset className="stack g2">
        <legend className="h3">Protective equipment</legend>
        {ppe.map((item, index) => (
          <div className="stack g2" key={index}>
            <label className="field">
              <span className="label">Item {index + 1}</span>
              <input
                className={styles.control}
                maxLength={100}
                value={item}
                onChange={(e) => setPpe((list) => list.map((s, i) => (i === index ? e.target.value : s)))}
              />
            </label>
            {ppe.length > 1 && (
              <div>
                <Button type="button" onClick={() => setPpe((list) => list.filter((_, i) => i !== index))}>
                  Remove item {index + 1}
                </Button>
              </div>
            )}
          </div>
        ))}
        <div>
          <Button type="button" disabled={ppe.length >= 30} onClick={() => setPpe((list) => [...list, ''])}>
            Add an item
          </Button>
        </div>
      </fieldset>
      <label className="field">
        <span className="label">Emergency arrangements (optional)</span>
        <textarea
          className={styles.control}
          name="emergency"
          rows={2}
          maxLength={2000}
          defaultValue={draft?.emergency ?? ''}
        />
      </label>
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          {rams ? 'Save draft' : 'Create RAMS'}
        </Button>
      </div>
      {problem && (
        <p role="alert" className="sm" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
    </form>
  );
}
