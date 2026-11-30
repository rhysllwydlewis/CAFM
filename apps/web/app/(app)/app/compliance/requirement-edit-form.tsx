'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import styles from './compliance.module.css';

interface Props {
  id: string;
  version: number;
  responsibleId: string | null;
  people: { id: string; name: string; role: string }[];
  values: {
    contractorName: string;
    firstDueOn: string;
    notes: string;
    notApplicable: boolean;
    notApplicableWhy: string;
  };
}

const text = (data: FormData, key: string) => String(data.get(key) ?? '').trim() || null;

/** Changes the details of a requirement. The check and place are fixed. */
export function RequirementEditForm({ id, version, responsibleId, people, values }: Props) {
  const router = useRouter();
  const [na, setNa] = useState(values.notApplicable);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setProblem('');
    let response: Response;
    try {
      response = await fetch(`/api/compliance/requirements/${id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          version,
          responsibleId: text(data, 'responsibleId'),
          contractorName: text(data, 'contractorName'),
          firstDueOn: text(data, 'firstDueOn'),
          notes: text(data, 'notes'),
          notApplicable: na,
          notApplicableWhy: na ? text(data, 'why') : null,
        }),
      });
    } catch {
      setBusy(false);
      return setProblem('Could not save. Check your connection and try again.');
    }
    setBusy(false);
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      return setProblem(typeof body?.message === 'string' ? body.message : 'Could not save. Try again.');
    }
    router.push(`/app/compliance/${id}`);
    router.refresh();
  }

  return (
    <form className="card-b stack g3" onSubmit={(event) => void submit(event)} aria-label="Edit requirement">
      <div className={styles.form}>
        <label className="field">
          <span className="label">Responsible person</span>
          <select className={styles.control} name="responsibleId" defaultValue={responsibleId ?? ''}>
            <option value="">Nobody yet</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.role})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Contractor</span>
          <input
            className={styles.control}
            name="contractorName"
            maxLength={120}
            defaultValue={values.contractorName}
          />
        </label>
        <label className="field">
          <span className="label">First due on</span>
          <input className={styles.control} type="date" name="firstDueOn" defaultValue={values.firstDueOn} />
        </label>
        <label className="field">
          <span className="label">Notes</span>
          <input className={styles.control} name="notes" maxLength={2000} defaultValue={values.notes} />
        </label>
      </div>
      <label className="row g2">
        <input type="checkbox" checked={na} onChange={(e) => setNa(e.target.checked)} />
        <span>This check does not apply here</span>
      </label>
      {na && (
        <label className="field">
          <span className="label">Why it does not apply</span>
          <input
            className={styles.control}
            name="why"
            maxLength={500}
            required
            defaultValue={values.notApplicableWhy}
          />
        </label>
      )}
      <div className="row g2">
        <Button type="submit" disabled={busy}>
          Save changes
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
