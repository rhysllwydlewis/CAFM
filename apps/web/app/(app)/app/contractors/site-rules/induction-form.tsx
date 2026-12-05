'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { send } from '../send';
import styles from '../../contracts/contracts.module.css';

export type InductionPerson = { membershipId: string; label: string };

/** Records that a contractor person has done the induction for a site. */
export function InductionForm({ locationId, people }: { locationId: string; people: InductionPerson[] }) {
  const router = useRouter();
  const [membershipId, setMembershipId] = useState(people[0]?.membershipId ?? '');
  const [doneOn, setDoneOn] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    const failed = await send('/site-visits/inductions', 'POST', {
      locationId,
      membershipId,
      // Today is left to the API (now), since 09:00 UTC may still be in the future.
      ...(doneOn && doneOn !== new Date().toISOString().slice(0, 10)
        ? { completedAt: new Date(`${doneOn}T09:00:00Z`).toISOString() }
        : {}),
      note: note.trim() || null,
    });
    setBusy(false);
    if (failed) return setProblem(failed);
    setNote('');
    setDoneOn('');
    router.refresh();
  }

  if (people.length === 0) return <p className="card-b muted">No contractor people to record an induction for yet.</p>;

  return (
    <form className="card-b stack g3" onSubmit={(event) => void submit(event)} aria-label="Record an induction">
      <label className="field">
        <span className="label">Contractor person</span>
        <select className={styles.control} value={membershipId} onChange={(e) => setMembershipId(e.target.value)}>
          {people.map((person) => (
            <option key={person.membershipId} value={person.membershipId}>
              {person.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="label">Done on</span>
        <input
          className={styles.control}
          type="date"
          max={new Date().toISOString().slice(0, 10)}
          value={doneOn}
          onChange={(e) => setDoneOn(e.target.value)}
        />
        <span className="sm muted">Leave empty for today.</span>
      </label>
      <label className="field">
        <span className="label">Note</span>
        <input className={styles.control} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Record induction'}
        </Button>
      </div>
    </form>
  );
}
