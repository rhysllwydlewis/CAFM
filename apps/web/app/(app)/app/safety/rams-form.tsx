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
  const locked = Boolean(rams?.approvedVersion);

  function change(index: number, patch: Partial<Row>) {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '').trim();
    const lines = (key: string) =>
      text(key)
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
    const content = {
      activity: text('activity'),
      hazards: rows.filter((row) => row.hazard.trim() || row.controls.trim()),
      methodSteps: lines('methodSteps'),
      ppe: text('ppe')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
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

      <label className="field">
        <span className="label">Method, one step per line</span>
        <textarea
          className={styles.control}
          name="methodSteps"
          required
          rows={5}
          defaultValue={draft?.methodSteps.join('\n')}
        />
      </label>
      <label className="field">
        <span className="label">Protective equipment, separated by commas</span>
        <input className={styles.control} name="ppe" defaultValue={draft?.ppe.join(', ')} />
      </label>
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
