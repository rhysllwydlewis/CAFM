'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { RFQ_MAX_INVITATIONS } from '@fmstead/shared';
import styles from '../../contracts/contracts.module.css';

/** Starts a request as a draft. Only approved companies can be asked. */
export function RfqForm({ companies }: { companies: { id: string; name: string }[] }) {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [scope, setScope] = useState('');
  const [closes, setCloses] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    if (chosen.length === 0) return setProblem('Choose at least one company to ask.');
    setBusy(true);
    try {
      const response = await fetch('/api/rfqs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          scope: scope.trim(),
          closesAt: closes ? new Date(closes).toISOString() : null,
          contractorIds: chosen,
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        const message = Array.isArray(data?.message) ? data.message.join(' ') : data?.message;
        return setProblem(typeof message === 'string' ? message : 'Could not save. Try again.');
      }
      const created = (await response.json()) as { id: string };
      router.push(`/app/contractors/rfqs/${created.id}`);
    } catch {
      setProblem('Could not save. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={'card card-b stack g4 ' + styles.form} onSubmit={(event) => void submit(event)}>
      <label className="field">
        <span className="label">What is the work?</span>
        <input
          className={styles.control}
          required
          maxLength={160}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="field">
        <span className="label">Scope: what the companies should price</span>
        <textarea
          className={styles.textarea}
          required
          maxLength={5000}
          rows={6}
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        />
      </label>
      <label className="field">
        <span className="label">Closes (optional)</span>
        <input
          className={styles.control}
          type="datetime-local"
          value={closes}
          onChange={(e) => setCloses(e.target.value)}
        />
      </label>
      <fieldset className="stack g2">
        <legend className="label">Companies to ask (up to {RFQ_MAX_INVITATIONS}, approved only)</legend>
        {companies.length === 0 && <p className="muted">No approved contractors yet.</p>}
        {companies.map((company) => (
          <label className="row g2" key={company.id}>
            <input
              type="checkbox"
              checked={chosen.includes(company.id)}
              disabled={!chosen.includes(company.id) && chosen.length >= RFQ_MAX_INVITATIONS}
              onChange={(e) =>
                setChosen(e.target.checked ? [...chosen, company.id] : chosen.filter((id) => id !== company.id))
              }
            />
            <span>{company.name}</span>
          </label>
        ))}
      </fieldset>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          Save as a draft
        </Button>
      </div>
    </form>
  );
}
