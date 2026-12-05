'use client';

import { useId, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import {
  ASSET_ATTACHMENT_MEDIA_TYPES,
  DOCUMENT_DETAIL_FIELDS,
  documentDetailProblems,
  type DocumentDetail,
} from '@fmstead/shared';
import { uploadFile } from '@/lib/attachment-client';
import { send } from '../contractors/send';
import styles from './documents.module.css';

type Folder = { id: string; name: string };
type Type = { id: string; name: string; requireExpiry: boolean; requireReview: boolean; requiredFields: string[] };

const orNull = (value: string) => value.trim() || null;

/** Adds a document with its first file, or (with `existing`) changes a document's details. */
export function DocumentForm({
  folders,
  types,
  existing,
  defaultFolderId,
}: {
  folders: Folder[];
  types: Type[];
  existing?: DocumentDetail;
  defaultFolderId?: string;
}) {
  const router = useRouter();
  const id = useId();
  const [title, setTitle] = useState(existing?.title ?? '');
  const [folderId, setFolderId] = useState(existing?.folderId ?? defaultFolderId ?? '');
  const [typeId, setTypeId] = useState(existing?.typeId ?? '');
  const [reference, setReference] = useState(existing?.reference ?? '');
  const [issuer, setIssuer] = useState(existing?.issuer ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [expiresOn, setExpiresOn] = useState(existing?.expiresOn ?? '');
  const [reviewOn, setReviewOn] = useState(existing?.reviewOn ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState('');
  const type = types.find((item) => item.id === typeId);
  const needs = (field: string) => !!type?.requiredFields.includes(field);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    setSaved('');
    const file = existing ? null : new FormData(event.currentTarget).get('file');
    if (!existing && (!(file instanceof File) || !file.size)) return setProblem('Choose a file to upload.');
    const body = {
      title,
      folderId: folderId || null,
      typeId: typeId || null,
      reference: orNull(reference),
      issuer: orNull(issuer),
      description: orNull(description),
      expiresOn: orNull(expiresOn),
      reviewOn: orNull(reviewOn),
    };
    const missing = documentDetailProblems(type ?? null, body);
    if (missing.length) return setProblem(missing.join(' '));
    setBusy(true);
    if (existing) {
      const failed = await send(`/documents/${existing.id}`, 'PUT', {
        ...body,
        version: existing.version,
        status: existing.status,
      });
      setBusy(false);
      if (failed) return setProblem(failed);
      setSaved('Saved.');
      return router.refresh();
    }
    try {
      const response = await fetch('/api/documents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const created = (await response.json().catch(() => null)) as { id?: string; message?: string | string[] } | null;
      if (!response.ok || !created?.id) {
        const message = Array.isArray(created?.message) ? created.message.join(' ') : created?.message;
        throw new Error(message || 'Could not save. Try again.');
      }
      try {
        await uploadFile(`/documents/${created.id}/versions`, file as File, false);
      } catch (error) {
        // The document exists without a file, so take the person to it to add the file again.
        router.push(`/app/documents/${created.id}`);
        throw error;
      }
      router.push(`/app/documents/${created.id}`);
      router.refresh();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const label = (text: string, required: boolean) => (required ? `${text} (needed for this type)` : text);

  return (
    <form
      className="card-b stack g3"
      onSubmit={(event) => void submit(event)}
      aria-label={existing ? 'Change details' : 'Add a document'}
    >
      <div className={styles.form}>
        <label className="field">
          <span className="label">Title</span>
          <input
            className={styles.control}
            required
            maxLength={200}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Type</span>
          <select className={styles.control} value={typeId} onChange={(event) => setTypeId(event.target.value)}>
            <option value="">No type</option>
            {types.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Folder</span>
          <select className={styles.control} value={folderId} onChange={(event) => setFolderId(event.target.value)}>
            <option value="">Not in a folder</option>
            {folders.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">{label(DOCUMENT_DETAIL_FIELDS.reference, needs('reference'))}</span>
          <input
            className={styles.control}
            maxLength={80}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">{label(DOCUMENT_DETAIL_FIELDS.issuer, needs('issuer'))}</span>
          <input
            className={styles.control}
            maxLength={120}
            value={issuer}
            onChange={(event) => setIssuer(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">{label('Expiry date', !!type?.requireExpiry)}</span>
          <input
            className={styles.control}
            type="date"
            value={expiresOn}
            onChange={(event) => setExpiresOn(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">{label('Review date', !!type?.requireReview)}</span>
          <input
            className={styles.control}
            type="date"
            value={reviewOn}
            onChange={(event) => setReviewOn(event.target.value)}
          />
        </label>
      </div>
      <label className="field">
        <span className="label">{label(DOCUMENT_DETAIL_FIELDS.description, needs('description'))}</span>
        <textarea
          className={styles.textarea}
          maxLength={1000}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      {!existing && (
        <label className="field" htmlFor={id}>
          <span className="label">File</span>
          <small className="muted" id={id + '-hint'}>
            JPEG, PNG, WebP or PDF, up to 8 MB.
          </small>
          <input
            id={id}
            name="file"
            type="file"
            aria-describedby={id + '-hint'}
            accept={ASSET_ATTACHMENT_MEDIA_TYPES.join(',')}
            required
          />
        </label>
      )}
      <div className="row g2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : existing ? 'Save details' : 'Upload document'}
        </Button>
      </div>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      {saved && <p role="status">{saved}</p>}
    </form>
  );
}
