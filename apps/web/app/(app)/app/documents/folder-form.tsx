'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { send } from '../contractors/send';
import styles from './documents.module.css';

/** Adds a folder, at the top or inside another one. */
export function FolderForm({ folders }: { folders: { id: string; name: string }[] }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    setDone('');
    setBusy(true);
    const failed = await send('/documents/folders', 'POST', { name, parentId: parentId || null });
    setBusy(false);
    if (failed) return setProblem(failed);
    setDone(`Added the folder ${name.trim()}.`);
    setName('');
    router.refresh();
  }

  return (
    <form className="card-b stack g2" onSubmit={(event) => void submit(event)} aria-label="Add a folder">
      <label className="field">
        <span className="label">New folder</span>
        <input
          className={styles.control}
          required
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="field">
        <span className="label">Inside</span>
        <select className={styles.control} value={parentId} onChange={(event) => setParentId(event.target.value)}>
          <option value="">Top level</option>
          {folders.map((folder) => (
            <option key={folder.id} value={folder.id}>
              {folder.name}
            </option>
          ))}
        </select>
      </label>
      <div>
        <Button type="submit" disabled={busy}>
          Add folder
        </Button>
      </div>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      {done && <p role="status">{done}</p>}
    </form>
  );
}
