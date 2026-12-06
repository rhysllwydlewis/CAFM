'use client';

import { useId, useState } from 'react';
import { Button, TextInput } from '@fmstead/ui';
import {
  LEGAL_HOLD_ENTITY_TYPES,
  RETENTION_MAX_DAYS,
  type AdminUser,
  type AdminUsersPage,
  type LegalHoldEntityType,
  type LegalHoldView,
  type RetentionPolicyView,
} from '@fmstead/shared';
import { adminRead, adminWrite } from '@/lib/admin-client';
import styles from '../admin.module.css';

const KIND_LABELS: Record<LegalHoldEntityType, string> = {
  request: 'Request',
  work_order: 'Work order',
  asset: 'Asset',
  contractor: 'Contractor',
  document: 'Document',
};

type Feedback = { text: string; error?: boolean } | undefined;

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function describe(days: number | null): string {
  if (days === null) return 'Kept indefinitely';
  const years = days % 365 === 0 ? ` (${days / 365} ${days === 365 ? 'year' : 'years'})` : '';
  return `${days.toLocaleString('en-GB')} days${years}`;
}

function Message({ feedback }: { feedback: Feedback }) {
  return (
    <p role="status" className={feedback?.error ? 'field-error' : 'muted'}>
      {feedback?.text}
    </p>
  );
}

/** Data and retention: periods, legal holds and subject access requests (admin-18-retention). */
export function RetentionManager({
  policies: firstPolicies,
  holds: firstHolds,
  canFindPeople,
}: {
  policies: RetentionPolicyView[];
  holds: LegalHoldView[];
  canFindPeople: boolean;
}) {
  const id = useId();
  const [policies, setPolicies] = useState(firstPolicies);
  const [editing, setEditing] = useState<string>();
  const [days, setDays] = useState('');
  const [policyFeedback, setPolicyFeedback] = useState<Feedback>();

  const [holds, setHolds] = useState(firstHolds);
  const [kind, setKind] = useState<LegalHoldEntityType>('work_order');
  const [recordId, setRecordId] = useState('');
  const [reason, setReason] = useState('');
  const [releasing, setReleasing] = useState<string>();
  const [releaseReason, setReleaseReason] = useState('');
  const [holdFeedback, setHoldFeedback] = useState<Feedback>();

  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<AdminUser[]>();
  const [erasing, setErasing] = useState<string>();
  const [eraseReason, setEraseReason] = useState('');
  const [personFeedback, setPersonFeedback] = useState<Feedback>();
  const [busy, setBusy] = useState(false);

  const message = (e: unknown, fallback: string): Feedback => ({
    text: e instanceof Error ? e.message : fallback,
    error: true,
  });

  async function savePolicy(type: string, value: number | null) {
    setBusy(true);
    setPolicyFeedback(undefined);
    try {
      const saved = await adminWrite<RetentionPolicyView>(
        `/admin/retention/policies/${type}`,
        { retentionDays: value },
        'PUT',
      );
      if (saved) setPolicies((all) => all.map((p) => (p.dataType === type ? saved : p)));
      setEditing(undefined);
      setPolicyFeedback({ text: 'Retention period saved.' });
    } catch (e) {
      setPolicyFeedback(message(e, 'Could not save the period.'));
    } finally {
      setBusy(false);
    }
  }

  function submitPolicy(event: React.FormEvent) {
    event.preventDefault();
    const value = Number(days);
    if (!editing) return;
    if (!/^\d+$/.test(days.trim()) || value < 1 || value > RETENTION_MAX_DAYS) {
      setPolicyFeedback({
        text: `Use a whole number of days, up to ${RETENTION_MAX_DAYS.toLocaleString('en-GB')}.`,
        error: true,
      });
      return;
    }
    void savePolicy(editing, value);
  }

  async function reloadHolds() {
    setHolds(await adminRead<LegalHoldView[]>('/admin/retention/holds'));
  }

  async function placeHold(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setHoldFeedback(undefined);
    try {
      await adminWrite('/admin/retention/holds', { entityType: kind, entityId: recordId.trim(), reason });
      setRecordId('');
      setReason('');
      await reloadHolds();
      setHoldFeedback({ text: 'Hold placed. The record will not be deleted until you release it.' });
    } catch (e) {
      setHoldFeedback(message(e, 'Could not place the hold.'));
    } finally {
      setBusy(false);
    }
  }

  async function releaseHold(event: React.FormEvent) {
    event.preventDefault();
    if (!releasing) return;
    setBusy(true);
    setHoldFeedback(undefined);
    try {
      await adminWrite(`/admin/retention/holds/${releasing}/release`, { reason: releaseReason });
      setReleasing(undefined);
      setReleaseReason('');
      await reloadHolds();
      setHoldFeedback({ text: 'Hold released.' });
    } catch (e) {
      setHoldFeedback(message(e, 'Could not release the hold.'));
    } finally {
      setBusy(false);
    }
  }

  async function search(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setPersonFeedback(undefined);
    setErasing(undefined);
    try {
      const page = await adminRead<AdminUsersPage>('/admin/users', { q: query, status: 'all', limit: 25 });
      setPeople(page.users);
      if (page.users.length === 0) setPersonFeedback({ text: 'No one matches that search.' });
    } catch (e) {
      setPersonFeedback(message(e, 'Could not search for people.'));
    } finally {
      setBusy(false);
    }
  }

  async function download(person: AdminUser) {
    setPersonFeedback(undefined);
    try {
      const data = await adminRead<Record<string, unknown>>(`/admin/retention/subjects/${person.membershipId}/export`);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `data-held-about-${person.membershipId}.json`;
      link.click();
      URL.revokeObjectURL(url);
      const cut = Object.entries(data)
        .filter(([, v]) => typeof v === 'object' && v !== null && (v as { truncated?: unknown }).truncated === true)
        .map(([key]) => key);
      setPersonFeedback(
        cut.length > 0
          ? {
              text: `Downloaded, but the file is incomplete: ${cut.join(', ')} had too many records to include in full. Do not send it as a complete subject access response.`,
              error: true,
            }
          : { text: `Downloaded the data held about ${person.name}.` },
      );
    } catch (e) {
      setPersonFeedback(message(e, 'Could not download the data.'));
    }
  }

  async function erase(event: React.FormEvent) {
    event.preventDefault();
    if (!erasing) return;
    setBusy(true);
    setPersonFeedback(undefined);
    try {
      await adminWrite(`/admin/retention/subjects/${erasing}/erase`, { reason: eraseReason });
      setErasing(undefined);
      setEraseReason('');
      setPersonFeedback({ text: 'Their data has been erased.' });
    } catch (e) {
      setPersonFeedback(message(e, 'Could not erase the data.'));
    } finally {
      setBusy(false);
    }
  }

  const active = holds.filter((h) => !h.releasedAt);
  const target = people?.find((p) => p.membershipId === erasing);
  const editingPolicy = policies.find((p) => p.dataType === editing);

  return (
    <>
      <section className="card" aria-labelledby={`${id}-periods`}>
        <div className="card-h">
          <h2 className="card-t" id={`${id}-periods`}>
            Retention periods
          </h2>
        </div>
        <div className="card-b stack g3">
          <p className="muted">
            Records past their period are deleted overnight, unless a legal hold covers them. Leave a period empty to
            keep that data until you choose one.
          </p>
          <div className={styles.tableWrap} role="region" aria-label="Retention periods table" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">How long each kind of data is kept</caption>
              <thead>
                <tr>
                  <th scope="col">Data</th>
                  <th scope="col">Kept for</th>
                  <th scope="col">Shortest allowed</th>
                  <th scope="col">Source</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {policies.map((p) => (
                  <tr key={p.dataType}>
                    <th scope="row">{p.label}</th>
                    <td>{describe(p.retentionDays)}</td>
                    <td>{p.minDays.toLocaleString('en-GB')} days</td>
                    <td>{p.custom ? 'Your setting' : 'Standard'}</td>
                    <td>
                      <Button
                        size="sm"
                        onClick={() => {
                          setEditing(p.dataType);
                          setDays(p.retentionDays === null ? '' : String(p.retentionDays));
                          setPolicyFeedback(undefined);
                        }}
                      >
                        Change<span className="sr-only"> period for {p.label}</span>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {editingPolicy && (
            <form className="stack g3" onSubmit={submitPolicy} aria-label={`Change period for ${editingPolicy.label}`}>
              <div className="field">
                <label className="label" htmlFor={`${id}-days`}>
                  {editingPolicy.label}: kept for (days)
                </label>
                <TextInput
                  id={`${id}-days`}
                  inputMode="numeric"
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  aria-describedby={`${id}-days-hint`}
                />
                <span className="hint" id={`${id}-days-hint`}>
                  {editingPolicy.minDays.toLocaleString('en-GB')} days or more, up to{' '}
                  {RETENTION_MAX_DAYS.toLocaleString('en-GB')} (25 years).
                </span>
              </div>
              <div className="row g2 wrap">
                <Button type="button" disabled={busy} onClick={() => void savePolicy(editingPolicy.dataType, null)}>
                  Keep indefinitely
                </Button>
                <span className="grow" />
                <Button type="button" onClick={() => setEditing(undefined)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={busy}>
                  Save period
                </Button>
              </div>
            </form>
          )}
          <Message feedback={policyFeedback} />
        </div>
      </section>

      <section className="card" aria-labelledby={`${id}-holds`}>
        <div className="card-h">
          <h2 className="card-t" id={`${id}-holds`}>
            Legal holds
          </h2>
        </div>
        <div className="card-b stack g3">
          <p className="muted">
            A held record is never deleted, by the overnight job or by hand, until the hold is released.
          </p>
          {holds.length === 0 ? (
            <p className="muted">No legal holds.</p>
          ) : (
            <div className={styles.tableWrap} role="region" aria-label="Legal holds table" tabIndex={0}>
              <table className="tbl">
                <caption className="sr-only">Legal holds, active first</caption>
                <thead>
                  <tr>
                    <th scope="col">Record</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Reason</th>
                    <th scope="col">Placed</th>
                    <th scope="col">Status</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {holds.map((h) => (
                    <tr key={h.id}>
                      <th scope="row" className="mono">
                        {h.entityId.slice(0, 8)}…
                      </th>
                      <td>{KIND_LABELS[h.entityType]}</td>
                      <td>{h.reason}</td>
                      <td>
                        {h.placedBy ?? 'Someone'} · {day(h.placedAt)}
                      </td>
                      <td>{h.releasedAt ? `Released ${day(h.releasedAt)}` : 'On hold'}</td>
                      <td>
                        {!h.releasedAt && (
                          <Button
                            size="sm"
                            onClick={() => {
                              setReleasing(h.id);
                              setReleaseReason('');
                              setHoldFeedback(undefined);
                            }}
                          >
                            Release
                            <span className="sr-only">
                              {' '}
                              hold on {KIND_LABELS[h.entityType]} {h.entityId.slice(0, 8)}
                            </span>
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {releasing && (
            <form className="stack g3" onSubmit={releaseHold} aria-label="Release a legal hold">
              <div className="field">
                <label className="label" htmlFor={`${id}-release`}>
                  Why is the hold being released?
                </label>
                <TextInput
                  id={`${id}-release`}
                  value={releaseReason}
                  maxLength={500}
                  onChange={(e) => setReleaseReason(e.target.value)}
                />
              </div>
              <div className="row g2">
                <span className="grow" />
                <Button type="button" onClick={() => setReleasing(undefined)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={busy}>
                  Release hold
                </Button>
              </div>
            </form>
          )}
          <form className="stack g3" onSubmit={placeHold} aria-label="Place a legal hold">
            <h3 className="medium">Place a hold</h3>
            <div className="stack g3">
              <div className="field">
                <label className="label" htmlFor={`${id}-kind`}>
                  Kind of record
                </label>
                <select
                  id={`${id}-kind`}
                  className={styles.control}
                  value={kind}
                  onChange={(e) => setKind(e.target.value as LegalHoldEntityType)}
                >
                  {LEGAL_HOLD_ENTITY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {KIND_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor={`${id}-record`}>
                  Record id
                </label>
                <TextInput
                  id={`${id}-record`}
                  value={recordId}
                  placeholder="Paste the id from the record"
                  onChange={(e) => setRecordId(e.target.value)}
                  aria-describedby={`${id}-record-hint`}
                />
                <span className="hint" id={`${id}-record-hint`}>
                  It is in the address of the record&apos;s page.
                </span>
              </div>
              <div className="field">
                <label className="label" htmlFor={`${id}-reason`}>
                  Reason
                </label>
                <TextInput
                  id={`${id}-reason`}
                  value={reason}
                  maxLength={500}
                  placeholder="Why is it on hold?"
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
            </div>
            <div className="row g2">
              <span className="muted sm">
                {active.length === 1 ? '1 record is on hold.' : `${active.length} records are on hold.`}
              </span>
              <span className="grow" />
              <Button type="submit" variant="primary" disabled={busy}>
                Place hold
              </Button>
            </div>
          </form>
          <Message feedback={holdFeedback} />
        </div>
      </section>

      <section className="card" aria-labelledby={`${id}-subjects`}>
        <div className="card-h">
          <h2 className="card-t" id={`${id}-subjects`}>
            Subject access requests
          </h2>
        </div>
        <div className="card-b stack g3">
          <p className="muted">
            Find a person, download everything this organisation holds about them, or erase it. Erasing keeps the
            records that must stay but removes who they were about. It cannot be undone.
          </p>
          {!canFindPeople ? (
            <p className="muted">You need permission to manage people to find someone here.</p>
          ) : (
            <form className="row wrap g2" onSubmit={search} role="search" aria-label="Find a person">
              <label className="sr-only" htmlFor={`${id}-find`}>
                Name, email or username
              </label>
              <TextInput
                id={`${id}-find`}
                value={query}
                placeholder="Name, email or username"
                onChange={(e) => setQuery(e.target.value)}
              />
              <Button type="submit" disabled={busy}>
                Search
              </Button>
            </form>
          )}
          {people && people.length > 0 && (
            <div className={styles.tableWrap} role="region" aria-label="People found" tabIndex={0}>
              <table className="tbl">
                <caption className="sr-only">People found</caption>
                <thead>
                  <tr>
                    <th scope="col">Person</th>
                    <th scope="col">Status</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {people.map((p) => (
                    <tr key={p.membershipId}>
                      <th scope="row">
                        {p.name}
                        <div className="faint xs">{p.email ?? p.username}</div>
                      </th>
                      <td>{p.status === 'active' ? 'Active' : p.status === 'invited' ? 'Invited' : 'Deactivated'}</td>
                      <td>
                        <span className="row g2 wrap">
                          <Button size="sm" onClick={() => void download(p)}>
                            Download data<span className="sr-only"> about {p.name}</span>
                          </Button>
                          {p.status === 'active' ? (
                            <span className="xs faint">Deactivate first to erase</span>
                          ) : (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => {
                                setErasing(p.membershipId);
                                setEraseReason('');
                                setPersonFeedback(undefined);
                              }}
                            >
                              Erase data<span className="sr-only"> about {p.name}</span>
                            </Button>
                          )}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {target && (
            <form className="stack g3" onSubmit={erase} aria-label={`Erase data about ${target.name}`}>
              <div className="callout danger" role="alert">
                <b>Erase data for {target.name}?</b> Notifications, saved views and push subscriptions are deleted, and
                their name is removed from notes. This cannot be undone. Give a reason for the audit log.
              </div>
              <div className="field">
                <label className="label" htmlFor={`${id}-erase`}>
                  Reason
                </label>
                <TextInput
                  id={`${id}-erase`}
                  value={eraseReason}
                  maxLength={500}
                  onChange={(e) => setEraseReason(e.target.value)}
                />
              </div>
              <div className="row g2">
                <span className="grow" />
                <Button type="button" onClick={() => setErasing(undefined)}>
                  Cancel
                </Button>
                <Button type="submit" variant="danger" disabled={busy}>
                  Erase data
                </Button>
              </div>
            </form>
          )}
          <Message feedback={personFeedback} />
        </div>
      </section>
    </>
  );
}
