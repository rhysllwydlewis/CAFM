'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { ATTACHMENT_MAX_BYTES, CONTRACTOR_DOCUMENT_TYPES } from '@fmstead/shared';
import { uploadFile } from '@/lib/attachment-client';
import styles from '../contracts/contracts.module.css';

const orNull = (value: string) => value.trim() || null;

/** Sends the organisation a certificate and its scan. It counts once they have checked and accepted it. */
export function CertificateForm({ organisation, askedFor }: { organisation: string; askedFor?: string }) {
  const router = useRouter();
  const [typeKey, setTypeKey] = useState(askedFor ?? 'public_liability');
  const [label, setLabel] = useState('');
  const [reference, setReference] = useState('');
  const [issuedOn, setIssuedOn] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sent, setSent] = useState('');
  /** Set once the details are with the organisation but the scan did not arrive, so a retry sends only the scan. */
  const [created, setCreated] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    setSent('');
    if (!file) return setProblem('Choose the scan or photo of the certificate.');
    if (file.size > ATTACHMENT_MAX_BYTES) return setProblem('Choose a file up to 8 MB.');
    setBusy(true);
    let id = created;
    if (!id) {
      const response = await fetch('/api/contractor-portal/documents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          typeKey,
          label: typeKey === 'other' ? orNull(label) : null,
          reference: orNull(reference),
          issuedOn: orNull(issuedOn),
          expiresOn: orNull(expiresOn),
        }),
      }).catch(() => null);
      const data = response ? await response.json().catch(() => null) : null;
      if (!response?.ok || typeof data?.id !== 'string') {
        setBusy(false);
        const message = Array.isArray(data?.message) ? data.message.join(' ') : data?.message;
        return setProblem(typeof message === 'string' ? message : 'Could not send it. Try again.');
      }
      id = data.id as string;
      setCreated(id);
    }
    try {
      await uploadFile(`/contractor-portal/documents/${id}/attachments`, file, false);
    } catch (error) {
      setBusy(false);
      return setProblem(
        `${error instanceof Error ? error.message : 'Could not upload the file.'} The details were sent, so choose the file again and send it.`,
      );
    }
    setBusy(false);
    setCreated(null);
    setFile(null);
    setReference('');
    setIssuedOn('');
    setExpiresOn('');
    setLabel('');
    (event.target as HTMLFormElement).reset();
    setSent(`Sent. ${organisation} will check it before it counts.`);
    router.refresh();
  }

  return (
    <form className="card-b stack g3" onSubmit={(event) => void submit(event)} aria-label="Send a certificate">
      <div className={styles.form}>
        <label className="field">
          <span className="label">Kind</span>
          <select
            className={styles.control}
            value={typeKey}
            disabled={!!created}
            onChange={(event) => setTypeKey(event.target.value)}
          >
            {Object.entries(CONTRACTOR_DOCUMENT_TYPES).map(([key, type]) => (
              <option key={key} value={key}>
                {type.label}
              </option>
            ))}
          </select>
        </label>
        {typeKey === 'other' && (
          <label className="field">
            <span className="label">What is it</span>
            <input
              className={styles.control}
              required
              maxLength={120}
              disabled={!!created}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          </label>
        )}
        <label className="field">
          <span className="label">Reference or number</span>
          <input
            className={styles.control}
            maxLength={80}
            disabled={!!created}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Issued on</span>
          <input
            className={styles.control}
            type="date"
            disabled={!!created}
            value={issuedOn}
            onChange={(event) => setIssuedOn(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Runs out on</span>
          <input
            className={styles.control}
            type="date"
            disabled={!!created}
            value={expiresOn}
            onChange={(event) => setExpiresOn(event.target.value)}
          />
          <span className="sm muted">Leave empty for one that doesn’t run out.</span>
        </label>
        <label className="field">
          <span className="label">Scan or photo (PDF, JPEG, PNG or WebP, up to 8 MB)</span>
          <input
            className={styles.control}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            required
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
      </div>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      {sent && (
        <p className="sm" role="status">
          {sent}
        </p>
      )}
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Sending…' : created ? 'Send the file' : 'Send certificate'}
        </Button>
      </div>
    </form>
  );
}
