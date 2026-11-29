'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  COMPLIANCE_RESULT_LABELS,
  COMPLIANCE_SCHEME_RESULTS,
  type ComplianceResultScheme,
  REMEDIAL_SEVERITIES,
  REMEDIAL_SEVERITY_LABELS,
  REMEDIAL_STATUSES,
} from '@fmstead/shared';
import { Button } from '@fmstead/ui';
import styles from './compliance.module.css';

async function send(method: 'POST' | 'PUT', path: string, body: unknown): Promise<string | null> {
  let response: Response;
  try {
    response = await fetch('/api' + path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return 'Could not save. Check your connection and try again.';
  }
  if (response.ok) return null;
  const data = await response.json().catch(() => null);
  return typeof data?.message === 'string' ? data.message : 'Could not save. Try again.';
}

const text = (data: FormData, key: string) => {
  const value = String(data.get(key) ?? '').trim();
  return value || null;
};

/** Records a certificate, and a defect it found if there was one. */
export function CertificateForm({ requirementId, scheme }: { requirementId: string; scheme: ComplianceResultScheme }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const defect = text(data, 'defect');
    setBusy(true);
    setProblem('');
    const failed = await send('POST', `/compliance/requirements/${requirementId}/certificates`, {
      reference: text(data, 'reference'),
      issuedOn: text(data, 'issuedOn'),
      expiresOn: text(data, 'expiresOn'),
      result: text(data, 'result'),
      issuedBy: text(data, 'issuedBy'),
      remedials: defect ? [{ title: defect, severity: text(data, 'severity') }] : [],
    });
    setBusy(false);
    if (failed) return setProblem(failed);
    form.reset();
    router.refresh();
  }

  return (
    <form className="card-b stack g3" onSubmit={(event) => void submit(event)} aria-label="Record a certificate">
      <div className={styles.form}>
        <label className="field">
          <span className="label">Reference</span>
          <input className={styles.control} name="reference" maxLength={120} />
        </label>
        <label className="field">
          <span className="label">Issued on</span>
          <input className={styles.control} type="date" name="issuedOn" required />
        </label>
        <label className="field">
          <span className="label">Expires on</span>
          <input className={styles.control} type="date" name="expiresOn" />
        </label>
        <label className="field">
          <span className="label">Result</span>
          <select className={styles.control} name="result">
            {COMPLIANCE_SCHEME_RESULTS[scheme].map((key) => (
              <option key={key} value={key}>
                {COMPLIANCE_RESULT_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Issued by</span>
          <input className={styles.control} name="issuedBy" maxLength={160} />
        </label>
        <label className="field">
          <span className="label">Defect found (optional)</span>
          <input className={styles.control} name="defect" maxLength={200} />
        </label>
        <label className="field">
          <span className="label">Defect severity</span>
          <select className={styles.control} name="severity" defaultValue="c2">
            {REMEDIAL_SEVERITIES.map((key) => (
              <option key={key} value={key}>
                {REMEDIAL_SEVERITY_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row g2">
        <Button type="submit" disabled={busy}>
          Record certificate
        </Button>
        {problem && (
          <span className="sm field-error" role="alert">
            {problem}
          </span>
        )}
      </div>
    </form>
  );
}

/** Moves a remedial action on, or closes it with a note. */
export function RemedialStatusForm({ id, status, version }: { id: string; status: string; version: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setProblem('');
    const failed = await send('PUT', `/compliance/remedials/${id}`, {
      status: text(data, 'status'),
      closedNote: text(data, 'note'),
      version,
    });
    setBusy(false);
    if (failed) return setProblem(failed);
    router.refresh();
  }

  return (
    <form className={styles.inlineForm} onSubmit={(event) => void submit(event)} aria-label="Change status">
      <label>
        <span className="sr-only">Status</span>
        <select className={styles.control} name="status" defaultValue={status}>
          {REMEDIAL_STATUSES.map((key) => (
            <option key={key} value={key}>
              {key.replace('_', ' ')}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="sr-only">Note when closing</span>
        <input className={styles.control} name="note" placeholder="Note" maxLength={1000} />
      </label>
      <Button type="submit" disabled={busy}>
        Save
      </Button>
      {problem && (
        <span className="sm field-error" role="alert">
          {problem}
        </span>
      )}
    </form>
  );
}
