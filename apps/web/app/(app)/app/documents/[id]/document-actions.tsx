'use client';

import { useId, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { ASSET_ATTACHMENT_MEDIA_TYPES, type DocumentDetail } from '@fmstead/shared';
import { uploadFile } from '@/lib/attachment-client';
import { send } from '../../contractors/send';

/** Check-out and check-in, archive and restore. */
export function DocumentActions({ document, mine }: { document: DocumentDetail; mine: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const archived = document.status === 'archived';

  async function run(path: string, method: string, body?: unknown) {
    setBusy(true);
    setProblem('');
    const failed = await send(path, method, body);
    setBusy(false);
    if (failed) return setProblem(failed);
    router.refresh();
  }

  return (
    <div className="stack g2">
      <div className="row wrap g2">
        {/* A held document can be released even when archived, or nobody else could restore it. */}
        {document.checkedOutById ? (
          <Button disabled={busy} onClick={() => void run(`/documents/${document.id}/check-in`, 'POST')}>
            {mine ? 'Check in' : `Release (held by ${document.checkedOutByName ?? 'someone'})`}
          </Button>
        ) : (
          !archived && (
            <Button disabled={busy} onClick={() => void run(`/documents/${document.id}/check-out`, 'POST')}>
              Check out
            </Button>
          )
        )}
        <Button
          disabled={busy}
          onClick={() =>
            void run(`/documents/${document.id}`, 'PUT', {
              title: document.title,
              folderId: document.folderId,
              typeId: document.typeId,
              reference: document.reference,
              issuer: document.issuer,
              description: document.description,
              expiresOn: document.expiresOn,
              reviewOn: document.reviewOn,
              version: document.version,
              status: archived ? 'active' : 'archived',
            })
          }
        >
          {archived ? 'Restore' : 'Archive'}
        </Button>
      </div>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
    </div>
  );
}

/** Adds a new version of the file. */
export function AddVersion({ id }: { id: string }) {
  const router = useRouter();
  const field = useId();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get('file');
    if (!(file instanceof File) || !file.size) return;
    setBusy(true);
    setProblem('');
    setDone('');
    try {
      await uploadFile(`/documents/${id}/versions`, file, false);
      form.reset();
      setDone('Added a new version.');
      router.refresh();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not upload the file.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card-b stack g2" onSubmit={(event) => void submit(event)} aria-label="Version upload">
      <label className="field" htmlFor={field}>
        <span className="label">New version</span>
        <small className="muted" id={field + '-hint'}>
          JPEG, PNG, WebP or PDF, up to 8 MB.
        </small>
        <input
          id={field}
          name="file"
          type="file"
          aria-describedby={field + '-hint'}
          accept={ASSET_ATTACHMENT_MEDIA_TYPES.join(',')}
          required
        />
      </label>
      <div>
        <Button type="submit" icon="upload" disabled={busy}>
          {busy ? 'Uploading…' : 'Upload new version'}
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
