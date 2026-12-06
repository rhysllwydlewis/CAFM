'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@fmstead/ui';
import {
  ATTACHMENT_MAX_BYTES,
  PHOTO_MEDIA_TYPES,
  PHOTO_PHASES,
  PHOTO_PHASE_LABELS,
  type PhotoPhase,
  type WorkOrderPhoto,
} from '@fmstead/shared';
import styles from '../contracts/contracts.module.css';

/** Before and after photos of one of the company's jobs: the ones already sent, and a small form to add another. */
export function JobPhotos({ id, number }: { id: string; number: string }) {
  const [open, setOpen] = useState(false);
  const [photos, setPhotos] = useState<WorkOrderPhoto[] | null>(null);
  const [phase, setPhase] = useState<PhotoPhase>('before');
  const [caption, setCaption] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const base = `/api/contractor-portal/jobs/${id}/photos`;

  async function load() {
    const response = await fetch(base).catch(() => null);
    const data = response?.ok ? await response.json().catch(() => null) : null;
    setPhotos(Array.isArray(data) ? (data as WorkOrderPhoto[]) : []);
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    // The file input is unmounted with the panel, so a chosen file must not outlive its display.
    if (!next) setFile(null);
    if (next && photos === null) void load();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setProblem('');
    if (!file) return setProblem('Choose a photo.');
    if (file.size > ATTACHMENT_MAX_BYTES) return setProblem('Choose a photo up to 8 MB.');
    if (file.type && !(PHOTO_MEDIA_TYPES as readonly string[]).includes(file.type)) {
      return setProblem('Choose a JPEG, PNG or WebP photo.');
    }
    setBusy(true);
    const form = new FormData();
    form.set('file', file);
    const query = new URLSearchParams({ phase, ...(caption.trim() ? { caption: caption.trim() } : {}) });
    const response = await fetch(`${base}?${query}`, { method: 'PUT', body: form }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      const error = response ? await response.json().catch(() => null) : null;
      return setProblem(typeof error?.message === 'string' ? error.message : 'Could not send the photo. Try again.');
    }
    setFile(null);
    setCaption('');
    (event.target as HTMLFormElement).reset();
    await load();
  }

  return (
    <div className="stack g2">
      <div>
        <Button size="sm" aria-expanded={open} onClick={toggle}>
          Photos
        </Button>
      </div>
      {open && (
        <div className="stack g2">
          {photos && photos.length > 0 && (
            <ul className="stack g1 sm" aria-label={`Photos of ${number}`}>
              {photos.map((photo) => (
                <li key={photo.id}>
                  <a href={`${base}/${photo.id}`} target="_blank" rel="noreferrer">
                    {PHOTO_PHASE_LABELS[photo.phase]}: {photo.caption || photo.filename}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {photos && photos.length === 0 && <p className="sm muted">No photos yet.</p>}
          <form className="stack g2" onSubmit={(event) => void submit(event)} aria-label={`Add a photo to ${number}`}>
            <label className="field">
              <span className="label">When was it taken?</span>
              <select
                className={styles.control}
                value={phase}
                onChange={(event) => setPhase(event.target.value as PhotoPhase)}
              >
                {PHOTO_PHASES.map((value) => (
                  <option key={value} value={value}>
                    {PHOTO_PHASE_LABELS[value]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="label">Photo</span>
              <input
                className={styles.control}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
            </label>
            <label className="field">
              <span className="label">Caption (optional)</span>
              <input
                className={styles.control}
                maxLength={150}
                value={caption}
                onChange={(event) => setCaption(event.target.value)}
              />
            </label>
            <div>
              <Button type="submit" variant="primary" size="sm" disabled={busy}>
                Send photo
              </Button>
            </div>
            {problem && (
              <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
                {problem}
              </p>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
