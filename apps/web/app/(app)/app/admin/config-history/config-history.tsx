'use client';

import { useId, useRef, useState } from 'react';
import { Button, Icon } from '@fmstead/ui';
import { adminRead, adminWrite } from '@/lib/admin-client';
import styles from '../admin.module.css';

export interface HistoryRow {
  id: string;
  kind: string;
  kindLabel: string;
  entityId: string;
  version: number;
  name: string | null;
  createdAt: string;
  createdBy: string | null;
}
interface Change {
  path: string;
  before?: unknown;
  after?: unknown;
}
interface Versions {
  kind: string;
  kindLabel: string;
  entityId: string;
  rollbackPath: string | null;
  versions: {
    version: number;
    current: boolean;
    name: string | null;
    createdAt: string;
    createdBy: string | null;
    changes: Change[];
  }[];
}
interface ImportItem {
  kind: string;
  name: string;
  action: 'create' | 'update' | 'reactivate' | 'unchanged';
  changes: Change[];
}
interface ImportPreview {
  items: ImportItem[];
  problems: string[];
  summary: Record<'create' | 'update' | 'reactivate' | 'unchanged', number>;
  canApply: boolean;
}

const FILTERS = [
  ['', 'All'],
  ['field_definition', 'Fields'],
  ['workflow_definition', 'Workflows'],
  ['number_sequence', 'Reference numbers'],
  ['asset_class', 'Asset classes'],
  ['request_type', 'Request types'],
  ['request_priority', 'Priorities'],
  ['request_mailbox', 'Mailboxes'],
  ['notification_template', 'Notification templates'],
] as const;
const ACTIONS: Record<ImportItem['action'], string> = {
  create: 'Create',
  update: 'Update',
  reactivate: 'Bring back',
  unchanged: 'No change',
};
const MAX_CHARS = 1_000_000;

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const show = (v: unknown) => (v === undefined || v === null ? '(none)' : typeof v === 'string' ? v : JSON.stringify(v));

function ChangeTable({ changes, caption }: { changes: Change[]; caption: string }) {
  if (changes.length === 0) return <p className="faint sm">Nothing changed from the version before.</p>;
  return (
    <div className={styles.tableWrap} role="region" aria-label={caption} tabIndex={0}>
      <table className="tbl">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">What changed</th>
            <th scope="col">Before</th>
            <th scope="col">After</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((c) => (
            <tr key={c.path}>
              <td className="mono">{c.path}</td>
              <td style={{ overflowWrap: 'anywhere' }}>{show(c.before)}</td>
              <td style={{ overflowWrap: 'anywhere' }}>{show(c.after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Configuration history, export and import (admin-16-config-history). */
export function ConfigHistory({ first }: { first: HistoryRow[] }) {
  const fileId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState(first);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<Versions>();
  const [shown, setShown] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [file, setFile] = useState<{ name: string; config: unknown }>();
  const [preview, setPreview] = useState<ImportPreview>();

  const fail = (e: unknown, fallback: string) =>
    setFeedback({ text: e instanceof Error ? e.message : fallback, error: true });

  async function reload(kind = filter) {
    setRows(await adminRead<HistoryRow[]>('/config/history', { kind }));
  }

  async function pick(kind: string) {
    setFilter(kind);
    setFeedback(undefined);
    setBusy(true);
    try {
      await reload(kind);
    } catch (e) {
      fail(e, 'Could not load the history.');
    } finally {
      setBusy(false);
    }
  }

  async function view(row: { kind: string; entityId: string }) {
    setFeedback(undefined);
    setBusy(true);
    try {
      const data = await adminRead<Versions>(`/config/history/${row.kind}/${row.entityId}`);
      setOpen(data);
      setShown(data.versions[0]?.version);
    } catch (e) {
      fail(e, 'Could not load the versions.');
    } finally {
      setBusy(false);
    }
  }

  async function rollback(version: number) {
    if (!open?.rollbackPath) return;
    if (!window.confirm(`Put version ${version} back? It is saved as a new version, so nothing is lost.`)) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      await adminWrite(open.rollbackPath.replace(/^\/api/, ''), { version });
      setFeedback({ text: `Version ${version} is back in place, saved as a new version.` });
      await Promise.all([view(open), reload()]);
    } catch (e) {
      fail(e, 'Could not roll back.');
    } finally {
      setBusy(false);
    }
  }

  async function choose(selected: File | undefined) {
    setPreview(undefined);
    setFeedback(undefined);
    setFile(undefined);
    if (!selected) return;
    if (selected.size > MAX_CHARS) return setFeedback({ text: 'The file is too large.', error: true });
    let config: unknown;
    try {
      config = JSON.parse(await selected.text());
    } catch {
      return setFeedback({ text: 'That file is not a configuration export.', error: true });
    }
    setFile({ name: selected.name, config });
    setBusy(true);
    try {
      setPreview((await adminWrite<ImportPreview>('/config/import/preview', { config })) ?? undefined);
    } catch (e) {
      fail(e, 'Could not check the file.');
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!file) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      const done = await adminWrite<ImportPreview>('/config/import', { config: file.config });
      const n = (done?.summary.create ?? 0) + (done?.summary.update ?? 0) + (done?.summary.reactivate ?? 0);
      setFeedback({ text: `Imported ${n} ${n === 1 ? 'change' : 'changes'}. Each is in the history above.` });
      setFile(undefined);
      setPreview(undefined);
      if (input.current) input.current.value = '';
      await reload();
    } catch (e) {
      fail(e, 'Could not import the file.');
    } finally {
      setBusy(false);
    }
  }

  const changes = preview ? preview.summary.create + preview.summary.update + preview.summary.reactivate : 0;
  const version = open?.versions.find((v) => v.version === shown);

  return (
    <>
      {feedback && (
        <div className={'callout' + (feedback.error ? ' danger' : '')} role={feedback.error ? 'alert' : 'status'}>
          <Icon name={feedback.error ? 'error' : 'success'} />
          <div className="grow">{feedback.text}</div>
        </div>
      )}
      <section className="card" aria-labelledby="hist-title">
        <div className="card-h">
          <h2 className="card-t" id="hist-title">
            Changes
          </h2>
        </div>
        <div className="card-b stack g3">
          <div className="seg" role="group" aria-label="Kind of setting">
            {FILTERS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={key === filter ? 'on' : undefined}
                aria-pressed={key === filter}
                disabled={busy}
                onClick={() => void pick(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className={styles.tableWrap} role="region" aria-label="Recent changes" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Recent changes to configuration, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Record</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Version</th>
                  <th scope="col">Changed by</th>
                  <th scope="col">When</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="medium">{r.name ?? r.entityId.slice(0, 8)}</td>
                    <td>{r.kindLabel}</td>
                    <td>v{r.version}</td>
                    <td>{r.createdBy ?? '—'}</td>
                    <td>{when(r.createdAt)}</td>
                    <td>
                      <Button type="button" disabled={busy} onClick={() => void view(r)}>
                        View changes
                      </Button>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="muted">
                      No changes yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {open && version && (
        <section className="card" aria-labelledby="ver-title">
          <div className="card-h">
            <h2 className="card-t" id="ver-title">
              {version.name ?? open.kindLabel} · version {version.version}
            </h2>
            <Button type="button" onClick={() => setOpen(undefined)}>
              Close
            </Button>
          </div>
          <div className="card-b stack g3">
            <div className="seg" role="group" aria-label="Versions">
              {open.versions.map((v) => (
                <button
                  key={v.version}
                  type="button"
                  className={v.version === shown ? 'on' : undefined}
                  aria-pressed={v.version === shown}
                  onClick={() => setShown(v.version)}
                >
                  v{v.version}
                  {v.current ? ' (current)' : ''}
                </button>
              ))}
            </div>
            <div className="sm">
              Changed by <b>{version.createdBy ?? 'the system'}</b> · {when(version.createdAt)}
              {version.version > 1 ? ` · compared with version ${version.version - 1}` : ''}
            </div>
            <ChangeTable changes={version.changes} caption={`Changes in version ${version.version}`} />
            {open.rollbackPath === null ? (
              <p className="faint sm">This kind of setting cannot be rolled back yet.</p>
            ) : (
              !version.current && (
                <div className="row g2">
                  <span className="grow"></span>
                  <Button type="button" disabled={busy} onClick={() => void rollback(version.version)}>
                    Roll back to version {version.version}
                  </Button>
                </div>
              )
            )}
            <div className="xs faint">
              Rolling back saves the old version as a new one, so nothing is lost. It is recorded in the audit log.
            </div>
          </div>
        </section>
      )}

      <section className="card" aria-labelledby="move-title">
        <div className="card-h">
          <h2 className="card-t" id="move-title">
            Move settings between organisations
          </h2>
        </div>
        <div className="card-b stack g3">
          <div className={styles.steps}>
            <div className="stack g2">
              <span className="medium">Export</span>
              <span className="sm muted">
                A file of your custom fields, reference number formats and workflows. It holds settings only, never
                records, people or secrets.
              </span>
              <div>
                <a className="btn secondary" href="/api/config/export" download="fmstead-configuration.json">
                  <Icon name="download" />
                  <span>Download configuration</span>
                </a>
              </div>
            </div>
            <div className="stack g2">
              <span className="medium">Import</span>
              <span className="sm muted">
                Choose a file from an export. You see what would change before anything is saved. Nothing is ever
                deleted.
              </span>
              <div className="row g2 wrap">
                <input
                  ref={input}
                  id={fileId}
                  type="file"
                  accept=".json,application/json"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => void choose(e.target.files?.[0])}
                />
                <label htmlFor={fileId} className="btn secondary">
                  <Icon name="upload" />
                  <span>Choose file</span>
                </label>
                {file && (
                  <span className="mono sm" style={{ overflowWrap: 'anywhere' }}>
                    {file.name}
                  </span>
                )}
              </div>
            </div>
          </div>
          {preview && preview.problems.length > 0 && (
            <div className="callout danger" role="alert">
              <Icon name="error" />
              <div className="grow">
                <b>
                  {preview.problems.length} {preview.problems.length === 1 ? 'problem' : 'problems'} found.
                </b>{' '}
                Nothing was imported.
                <ul>
                  {preview.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {preview && preview.problems.length === 0 && (
            <div className="callout" role="status">
              <Icon name="info" />
              <div className="grow">
                <b>
                  {changes} {changes === 1 ? 'change' : 'changes'}.
                </b>{' '}
                Nothing is saved until you import.
              </div>
            </div>
          )}
          {preview && preview.items.length > 0 && (
            <div className={styles.tableWrap} role="region" aria-label="What the file would change" tabIndex={0}>
              <table className="tbl">
                <caption className="sr-only">What the file would change</caption>
                <thead>
                  <tr>
                    <th scope="col">Kind</th>
                    <th scope="col">Name</th>
                    <th scope="col">Action</th>
                    <th scope="col">What changes</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.items.map((item) => (
                    <tr key={item.kind + item.name}>
                      <td>{item.kind}</td>
                      <td className="medium">{item.name}</td>
                      <td>{ACTIONS[item.action]}</td>
                      <td className="mono sm">{item.changes.map((c) => c.path).join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {file && (
            <div className="row g2">
              <span className="grow"></span>
              <Button
                type="button"
                variant="primary"
                disabled={busy || !preview?.canApply || changes === 0}
                onClick={() => void apply()}
              >
                {changes === 0 ? 'Nothing to import' : `Import ${changes} ${changes === 1 ? 'change' : 'changes'}`}
              </Button>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
