'use client';

import { useCallback, useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, Icon, TextInput } from '@fmstead/ui';
import { helpdeskWrite, HelpdeskError } from '@/lib/helpdesk-client';
import { readQueuedScans, queueRoundScan, removeQueuedScan, type QueuedRoundScan } from '@/lib/mobile-store';
import { useCamera } from '@/lib/use-camera';
import type { RoundRun } from '@/lib/inspections';
import styles from '../../../inspections.module.css';

const stopTime = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone: 'Europe/London' });

/** The stops of a walk, and the ways to prove one: a label's code, or a stop picked by hand with a note. */
export function WalkForm({
  run,
  editable,
  owner,
  phone = false,
}: {
  run: RoundRun;
  editable: boolean;
  owner: string;
  /** The phone layout: a card for each stop, as on the mobile mockup, instead of the desktop list. */
  phone?: boolean;
}) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  // Stay busy until the refreshed walk has arrived, so the next action never works from a stale list of stops.
  const busy = sending || refreshing;
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [camera, setCamera] = useState(false);
  const scanForm = useRef<HTMLFormElement>(null);
  // A code read by the camera fills the label code and records the stop, the same as typing it.
  const onCode = useCallback((code: string) => {
    setCamera(false);
    const form = scanForm.current;
    if (!form) return;
    (form.elements.namedItem('method') as HTMLSelectElement).value = 'qr';
    (form.elements.namedItem('code') as HTMLInputElement).value = code;
    form.requestSubmit();
  }, []);
  const { video, state } = useCamera(camera, onCode);
  // Scans made without signal, kept on this phone until they can be sent.
  const [queued, setQueued] = useState<QueuedRoundScan[]>([]);
  const flushing = useRef(false);
  const reload = useCallback(() => {
    readQueuedScans(run.id, owner).then(setQueued, () => setQueued([]));
  }, [run.id, owner]);

  // Sends the saved scans in order. A scan the server refuses is dropped with its reason, and a lost connection
  // leaves the rest for next time. Repeating a scan is safe because the server ignores a stop it already has.
  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    let sent = 0;
    try {
      for (const scan of await readQueuedScans(run.id, owner)) {
        try {
          await helpdeskWrite(`/inspections/rounds/runs/${run.id}/scans`, scan.body);
          await removeQueuedScan(scan.id);
          sent += 1;
        } catch (problem) {
          // Keep the scan for a lost connection, an expired sign-in, a busy or faulty server. Drop only a refusal.
          const refused =
            problem instanceof HelpdeskError &&
            problem.status >= 400 &&
            problem.status < 500 &&
            ![401, 408, 429].includes(problem.status);
          if (!refused) break;
          await removeQueuedScan(scan.id);
          setError(
            'A scan saved on this phone was refused: ' + (problem instanceof Error ? problem.message : 'Try again.'),
          );
        }
      }
    } finally {
      flushing.current = false;
    }
    reload();
    if (sent) {
      setMessage(sent === 1 ? 'A saved scan was sent.' : `${sent} saved scans were sent.`);
      startRefresh(() => router.refresh());
    }
  }, [run.id, owner, reload, router]);

  useEffect(() => {
    void flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, [flush]);
  // A stop chosen by hand can be marked. A label's code can't be matched to its stop without the server.
  const waiting = (stopId: string) => queued.some((scan) => scan.body.checkpointId === stopId);
  const firstOpen = run.checkpoints.find((stop) => !stop.scanned)?.id;

  async function send(path: string, body: unknown, done: string, reset?: HTMLFormElement) {
    setSending(true);
    setError('');
    setMessage('');
    try {
      await helpdeskWrite(`/inspections/rounds/runs/${run.id}${path}`, body);
      reset?.reset();
      setMessage(done);
      startRefresh(() => router.refresh());
    } catch (problem) {
      if (path === '/scans' && problem instanceof TypeError && typeof body === 'object' && body) {
        // No signal: keep the scan on this phone and send it when the connection returns.
        try {
          await queueRoundScan(run.id, owner, body as Record<string, unknown>);
          reset?.reset();
          reload();
          // The connection may already be back, so try again now rather than wait for another online event.
          if (navigator.onLine) setTimeout(() => void flush(), 3000);
          setMessage('No signal. The stop is saved on this phone and will be sent when you are back online.');
        } catch {
          setError('Could not save. Try again.');
        }
      } else {
        setError(problem instanceof Error ? problem.message : 'Could not save. Try again.');
      }
    }
    setSending(false);
  }

  function scan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    const manual = text('method') === 'manual';
    void send(
      '/scans',
      {
        method: manual ? 'manual' : 'qr',
        ...(manual ? { checkpointId: text('checkpointId') } : { code: text('code') }),
        outcome: text('outcome') || 'ok',
        ...(text('note') ? { note: text('note') } : {}),
      },
      'Stop recorded.',
      form,
    );
  }

  return (
    <div className="stack g4">
      {phone ? (
        <section className="stack g2" aria-labelledby="walk-stops">
          <h2 id="walk-stops" className="sr-only">
            Stops
          </h2>
          <progress
            className={styles.walkProgress}
            aria-label="Required stops scanned"
            value={run.requiredScanned}
            max={Math.max(run.requiredCount, 1)}
          />
          <ol className={styles.stopCards}>
            {run.checkpoints.map((stop) => {
              const found = run.scans.find((s) => s.checkpointId === stop.id);
              const issue = found?.outcome === 'issue';
              return (
                <li
                  key={stop.id}
                  className={'m-card ' + styles.stopCard}
                  data-state={found ? (issue ? 'issue' : 'done') : 'open'}
                >
                  <Icon name={found ? (issue ? 'warning' : 'success') : 'scan'} size={20} />
                  <span className={styles.stopName}>
                    <span className="medium">{stop.label}</span>
                    {stop.required ? null : <span className="sm faint"> (optional)</span>}
                    {issue ? <span className="sm"> Problem</span> : null}
                    {found?.note ? (
                      <span className="sm faint">
                        {issue ? ': ' : ' '}
                        {found.note}
                      </span>
                    ) : null}
                  </span>
                  {found ? (
                    <time className="sm faint" dateTime={found.scannedAt}>
                      {stopTime.format(new Date(found.scannedAt))}
                    </time>
                  ) : waiting(stop.id) ? (
                    <span className="sm faint">Waiting to send</span>
                  ) : (
                    <span className="sm faint">Not yet</span>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ) : (
        <section className="card" aria-labelledby="walk-stops">
          <div className="card-h">
            <h2 id="walk-stops">Stops</h2>
            <span>
              {run.requiredScanned} of {run.requiredCount} required
            </span>
          </div>
          <div className="card-b">
            <progress
              className={styles.walkProgress}
              aria-label="Required stops scanned"
              value={run.requiredScanned}
              max={Math.max(run.requiredCount, 1)}
            />
          </div>
          <ol className="card-b stack g2">
            {run.checkpoints.map((stop) => {
              const found = run.scans.find((s) => s.checkpointId === stop.id);
              return (
                <li key={stop.id}>
                  {stop.label}
                  {stop.required ? '' : ' (optional)'}:{' '}
                  <span className={'badge ' + (found ? (found.outcome === 'issue' ? 'danger' : 'success') : 'outline')}>
                    {found ? (found.outcome === 'issue' ? 'Problem' : 'Scanned') : 'Not yet'}
                  </span>
                  {found ? <time dateTime={found.scannedAt}> {stopTime.format(new Date(found.scannedAt))}</time> : null}
                  {found?.note ? ` ${found.note}` : ''}
                  {!found && waiting(stop.id) ? <span className="badge warning"> Waiting to send</span> : null}
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {queued.length > 0 && (
        <p role="status" className="badge warning">
          {queued.length === 1 ? '1 scan is' : `${queued.length} scans are`} saved on this phone and will be sent when
          you are back online.
        </p>
      )}
      {editable && (
        <>
          <form className="card card-b stack g3" onSubmit={scan} aria-label="Record a stop" ref={scanForm}>
            <h2>Record a stop</h2>
            {camera && (
              <video
                ref={video}
                muted
                playsInline
                aria-label="Camera view"
                style={{ width: '100%', borderRadius: 12 }}
              />
            )}
            {state === 'unsupported' && <p role="status">This browser cannot scan. Type the label code instead.</p>}
            {state === 'denied' && (
              <p role="alert">The camera is not available. Allow it in the browser, or type the label code instead.</p>
            )}
            <div>
              <Button type="button" disabled={busy} onClick={() => setCamera((on) => !on)}>
                {camera ? 'Stop camera' : 'Scan label with camera'}
              </Button>
            </div>
            <Field label="How" htmlFor="scan-method">
              <select id="scan-method" name="method" className={styles.control} defaultValue="qr">
                <option value="qr">Label code (scanned or typed)</option>
                <option value="manual">Label would not read: choose the stop</option>
              </select>
            </Field>
            <Field label="Label code" htmlFor="scan-code">
              <TextInput id="scan-code" name="code" autoComplete="off" />
            </Field>
            <Field label="Stop (only if the label would not read)" htmlFor="scan-stop">
              <select
                id="scan-stop"
                key={firstOpen ?? 'all-scanned'}
                name="checkpointId"
                className={styles.control}
                defaultValue={firstOpen}
              >
                {run.checkpoints.map((stop) => (
                  <option key={stop.id} value={stop.id}>
                    {stop.label}
                    {stop.scanned ? ' (recorded)' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Result" htmlFor="scan-outcome">
              <select id="scan-outcome" name="outcome" className={styles.control} defaultValue="ok">
                <option value="ok">All fine</option>
                <option value="issue">There is a problem</option>
              </select>
            </Field>
            <Field label="Note (needed for a problem, or when the label would not read)" htmlFor="scan-note">
              <TextInput id="scan-note" name="note" maxLength={500} />
            </Field>
            <div>
              <Button type="submit" variant="primary" disabled={busy}>
                Record stop
              </Button>
            </div>
          </form>
          <div className="row g2">
            <Button
              type="button"
              variant="primary"
              disabled={busy || queued.length > 0}
              onClick={() => void send('/complete', { version: run.version }, 'Walk finished.')}
            >
              Finish walk
            </Button>
            <Button
              type="button"
              disabled={busy || queued.length > 0}
              onClick={() => void send('/abandon', { version: run.version }, 'Walk stopped.')}
            >
              Stop walk
            </Button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
