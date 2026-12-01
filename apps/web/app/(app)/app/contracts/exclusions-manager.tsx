'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { EXCLUSION_KIND_LABELS, EXCLUSION_KINDS, type ExclusionKind, type ExclusionView } from '@fmstead/shared';
import { longDay } from '@/lib/ppm-format';
import styles from './contracts.module.css';

async function fail(response: Response, fallback: string) {
  const body = await response.json().catch(() => null);
  const message = Array.isArray(body?.message) ? body.message.join(' ') : body?.message;
  return typeof message === 'string' ? message : fallback;
}

/** Work left out of the measures: one job (a delay the client caused) or a run of days (force majeure). */
export function ExclusionsManager({ contractId, exclusions }: { contractId: string; exclusions: ExclusionView[] }) {
  const router = useRouter();
  const [scope, setScope] = useState<'job' | 'days'>('job');
  const [kind, setKind] = useState<ExclusionKind>('client_delay');
  const [reason, setReason] = useState('');
  const [jobNumber, setJobNumber] = useState('');
  const [startsOn, setStartsOn] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    if (!reason.trim()) return setProblem('Say why it is left out.');
    setBusy(true);
    try {
      let body: object;
      if (scope === 'job') {
        const wanted = jobNumber.trim().toUpperCase();
        const found = await fetch(`/api/work-orders?q=${encodeURIComponent(wanted)}&view=all&limit=10`);
        const page = found.ok ? ((await found.json()) as { items: { id: string; number: string }[] }) : { items: [] };
        const job = page.items.find((item) => item.number.toUpperCase() === wanted);
        if (!job) {
          setBusy(false);
          return setProblem('No job has that number. Enter it as it shows on the job, such as WO-00123.');
        }
        body = { kind, reason: reason.trim(), workOrderId: job.id };
      } else {
        if (!startsOn || !endsOn) {
          setBusy(false);
          return setProblem('Choose the first and last day.');
        }
        body = { kind, reason: reason.trim(), startsOn, endsOn };
      }
      const response = await fetch(`/api/contracts/${contractId}/exclusions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        setBusy(false);
        return setProblem(await fail(response, 'Could not save. Try again.'));
      }
    } catch {
      setBusy(false);
      return setProblem('Could not save. Check your connection and try again.');
    }
    setBusy(false);
    setReason('');
    setJobNumber('');
    setStartsOn('');
    setEndsOn('');
    router.refresh();
  }

  async function remove(id: string) {
    setBusy(true);
    setProblem('');
    try {
      const response = await fetch(`/api/contracts/${contractId}/exclusions/${id}`, { method: 'DELETE' });
      if (!response.ok) setProblem(await fail(response, 'Could not remove it. Try again.'));
      else router.refresh();
    } catch {
      setProblem('Could not remove it. Check your connection and try again.');
    }
    setBusy(false);
  }

  return (
    <div className="stack g4">
      <section className="card">
        <div className="card-h">
          <h2 className="h3">Left out of the measures</h2>
        </div>
        {exclusions.length === 0 ? (
          <p className="card-b muted">Nothing is left out.</p>
        ) : (
          <ul className="card-b stack g3" aria-label="Exclusions">
            {exclusions.map((item) => (
              <li className="row g2" key={item.id} style={{ justifyContent: 'space-between' }}>
                <span>
                  <strong>{EXCLUSION_KIND_LABELS[item.kind]}</strong>:{' '}
                  {item.workOrder
                    ? `job ${item.workOrder.number}, ${item.workOrder.title}`
                    : `jobs raised from ${longDay(item.startsOn!)} to ${longDay(item.endsOn!)}`}
                  <div className="sm muted">{item.reason}</div>
                </span>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove(item.id)}>
                  Remove<span className="sr-only"> {item.reason}</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="card-b sm muted">
          Once a month has been finalised, its exclusions can’t be removed, because it was measured without them.
        </p>
      </section>

      <section className="card">
        <div className="card-h">
          <h2 className="h3">Leave something out</h2>
        </div>
        <form className="card-b stack g4" onSubmit={(event) => void add(event)} aria-label="Add an exclusion">
          <div className={styles.form}>
            <label className="field">
              <span className="label">Why</span>
              <select
                className={styles.control}
                value={kind}
                onChange={(e) => setKind(e.target.value as ExclusionKind)}
              >
                {EXCLUSION_KINDS.map((key) => (
                  <option key={key} value={key}>
                    {EXCLUSION_KIND_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="label">What is left out</span>
              <select
                className={styles.control}
                value={scope}
                onChange={(e) => setScope(e.target.value as 'job' | 'days')}
              >
                <option value="job">One job</option>
                <option value="days">Every job raised in a run of days</option>
              </select>
            </label>
            {scope === 'job' ? (
              <label className="field">
                <span className="label">Job number</span>
                <input
                  className={styles.control}
                  placeholder="WO-00123"
                  value={jobNumber}
                  onChange={(e) => setJobNumber(e.target.value)}
                />
              </label>
            ) : (
              <>
                <label className="field">
                  <span className="label">First day</span>
                  <input
                    className={styles.control}
                    type="date"
                    value={startsOn}
                    onChange={(e) => setStartsOn(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="label">Last day</span>
                  <input
                    className={styles.control}
                    type="date"
                    value={endsOn}
                    onChange={(e) => setEndsOn(e.target.value)}
                  />
                </label>
              </>
            )}
          </div>
          <label className="field">
            <span className="label">Reason, as you would give it if asked</span>
            <textarea
              className={styles.textarea}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {problem && (
            <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
              {problem}
            </p>
          )}
          <div>
            <Button type="submit" variant="primary" disabled={busy}>
              Leave it out
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
