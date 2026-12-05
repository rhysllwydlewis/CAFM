'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { DOCUMENT_SHARE_DEFAULT_DAYS, DOCUMENT_SHARE_MAX_DAYS, type DocumentShareItem } from '@fmstead/shared';
import { send } from '../../contractors/send';
import { longDay } from '@/lib/ppm-format';
import styles from '../documents.module.css';

const STATE_LABELS: Record<DocumentShareItem['state'], string> = {
  active: 'Active',
  expired: 'Expired',
  revoked: 'Withdrawn',
};

/** Links that let someone outside the organisation download the current file until a date. */
export function DocumentShares({
  id,
  shares,
  canShare,
}: {
  id: string;
  shares: DocumentShareItem[];
  /** False when the document cannot be shared now (archived, or no file yet). */
  canShare: boolean;
}) {
  const router = useRouter();
  const [recipient, setRecipient] = useState('');
  const [days, setDays] = useState(String(DOCUMENT_SHARE_DEFAULT_DAYS));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    setLink('');
    setCopied(false);
    setBusy(true);
    try {
      const response = await fetch(`/api/documents/${id}/shares`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipient, expiresInDays: Number(days) }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const message = Array.isArray(data?.message) ? data.message.join(' ') : data?.message;
        setProblem(typeof message === 'string' ? message : 'Could not make the link. Try again.');
        return;
      }
      setLink(`${window.location.origin}/shared/${data.token}`);
      setRecipient('');
      router.refresh();
    } catch {
      setProblem('Could not make the link. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(share: DocumentShareItem) {
    setProblem('');
    setBusy(true);
    const failed = await send(`/documents/${id}/shares/${share.id}`, 'DELETE');
    setBusy(false);
    if (failed) return setProblem(failed);
    router.refresh();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="card" aria-labelledby="shares-heading">
      <div className="card-h">
        <h2 className="h3" id="shares-heading">
          Shared outside the organisation
        </h2>
      </div>
      {canShare && (
        <form className="card-b stack g2" onSubmit={(event) => void create(event)} aria-label="Make a link">
          <p className="sm muted">
            Anyone with the link can download the current file until it expires. Withdraw it at any time.
          </p>
          <label className="field">
            <span className="label">Who is it for?</span>
            <input
              className={styles.control}
              required
              maxLength={200}
              value={recipient}
              onChange={(event) => setRecipient(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="label">Works for (days)</span>
            <input
              className={styles.control}
              type="number"
              inputMode="numeric"
              required
              min={1}
              max={DOCUMENT_SHARE_MAX_DAYS}
              value={days}
              onChange={(event) => setDays(event.target.value)}
            />
          </label>
          <div>
            <Button type="submit" disabled={busy}>
              Make link
            </Button>
          </div>
          {link && (
            <div className="stack g2" role="status">
              <p className="sm">Copy this link now. It is not shown again.</p>
              <input
                className={styles.control}
                readOnly
                aria-label="The new link"
                value={link}
                onFocus={(e) => e.target.select()}
              />
              <div>
                <Button type="button" onClick={() => void copy()}>
                  {copied ? 'Copied' : 'Copy link'}
                </Button>
              </div>
            </div>
          )}
        </form>
      )}
      {problem && (
        <p className="card-b sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      {shares.length === 0 ? (
        <p className="card-b muted">Not shared with anyone.</p>
      ) : (
        <ul className="card-b stack g2" aria-label="Links">
          {shares.map((share) => (
            <li key={share.id} className="row wrap g2">
              <span>
                <strong>{share.recipient}</strong>
                <span className="sm muted">
                  {' · '}
                  {STATE_LABELS[share.state]}, until {longDay(share.expiresAt.slice(0, 10))}, downloaded{' '}
                  {share.downloadCount} {share.downloadCount === 1 ? 'time' : 'times'}
                  {share.createdByName ? `, made by ${share.createdByName}` : ''}
                </span>
              </span>
              {share.state === 'active' && (
                <Button disabled={busy} onClick={() => void revoke(share)}>
                  Withdraw
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
