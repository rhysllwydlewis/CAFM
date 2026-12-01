'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { send } from './send';
import styles from '../contracts/contracts.module.css';

interface Person {
  membershipId: string;
  name: string;
  email: string | null;
}

/** The people who work for a contractor: members with the contractor role, one company each. */
export function UsersEditor({
  contractorId,
  people,
  options,
  canManage,
}: {
  contractorId: string;
  people: (Person & { status: string })[];
  options: Person[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function save(ids: string[]) {
    setBusy(true);
    setProblem('');
    const failed = await send(`/contractors/${contractorId}/users`, 'PUT', { membershipIds: ids });
    setBusy(false);
    if (failed) return setProblem(failed);
    setChoice('');
    router.refresh();
  }

  const ids = people.map((person) => person.membershipId);
  return (
    <div className="card-b stack g3">
      {people.length === 0 ? (
        <p className="muted">Nobody yet.</p>
      ) : (
        <ul className="stack g2" aria-label="Contractor people">
          {people.map((person) => (
            <li className="row g2" key={person.membershipId} style={{ justifyContent: 'space-between' }}>
              <span>
                {person.name}
                {person.email && <span className="sm muted"> · {person.email}</span>}
                {person.status !== 'active' && <span className="badge outline"> {person.status}</span>}
              </span>
              {canManage && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void save(ids.filter((id) => id !== person.membershipId))}
                >
                  Remove<span className="sr-only"> {person.name}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <div className="row g2 wrap">
          <label className="field">
            <span className="label">Add a person</span>
            <select className={styles.control} value={choice} onChange={(event) => setChoice(event.target.value)}>
              <option value="">{options.length ? 'Choose…' : 'Nobody free (invite them from People first)'}</option>
              {options.map((person) => (
                <option key={person.membershipId} value={person.membershipId}>
                  {person.name}
                  {person.email ? ` (${person.email})` : ''}
                </option>
              ))}
            </select>
          </label>
          <div style={{ alignSelf: 'flex-end' }}>
            <Button disabled={busy || !choice} onClick={() => void save([...ids, choice])}>
              Add person
            </Button>
          </div>
        </div>
      )}
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
    </div>
  );
}
