'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import {
  SOR_COST_KINDS,
  SOR_IMPORT_COLUMNS,
  type SorCostKind,
  type SorImportReport,
  type SorItemView,
} from '@fmstead/shared';
import { currencyDigits, minorToMoney, moneyToMinor } from '@/lib/money';
import { contractMoney } from '@/lib/contracts-format';
import styles from './contracts.module.css';

const KIND_LABELS: Record<SorCostKind, string> = {
  labour: 'Labour',
  parts: 'Parts and materials',
  subcontract: 'Sub-contract',
};

interface Form {
  code: string;
  description: string;
  unit: string;
  rate: string;
  trade: string;
  category: string;
  costKind: SorCostKind;
  active: boolean;
}
const BLANK: Form = {
  code: '',
  description: '',
  unit: 'each',
  rate: '',
  trade: '',
  category: '',
  costKind: 'subcontract',
  active: true,
};

/** The rates in a schedule: add or change one, and import a file of them. */
export function RateManager({
  libraryId,
  currency,
  items,
  readOnly = false,
}: {
  libraryId: string;
  currency: string;
  items: SorItemView[];
  readOnly?: boolean;
}) {
  const router = useRouter();
  const digits = currencyDigits(currency);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(BLANK);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [csv, setCsv] = useState('');
  const [report, setReport] = useState<SorImportReport | null>(null);
  const [imported, setImported] = useState('');
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => ({ ...current, [key]: value }));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    const rateMinor = moneyToMinor(form.rate, digits);
    if (rateMinor === null) return setProblem('Enter the rate as an amount, such as 48.90.');
    setBusy(true);
    let response: Response;
    try {
      response = await fetch(`/api/sor/libraries/${libraryId}/items${editing ? '/' + editing : ''}`, {
        method: editing ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          code: form.code.trim(),
          description: form.description.trim(),
          unit: form.unit.trim(),
          rateMinor,
          trade: form.trade.trim() || null,
          category: form.category.trim() || null,
          costKind: form.costKind,
          ...(editing ? { active: form.active } : {}),
        }),
      });
    } catch {
      setBusy(false);
      return setProblem('Could not save. Check your connection and try again.');
    }
    setBusy(false);
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const message = Array.isArray(body?.message) ? body.message.join(' ') : body?.message;
      return setProblem(typeof message === 'string' ? message : 'Could not save. Try again.');
    }
    setEditing(null);
    setForm(BLANK);
    router.refresh();
  }

  async function importFile(dryRun: boolean) {
    setProblem('');
    setImported('');
    if (!csv.trim()) return setProblem('Choose a file or paste the rates first.');
    setBusy(true);
    try {
      const response = await fetch(`/api/sor/libraries/${libraryId}/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ csv, dryRun }),
      });
      const body = await response.json().catch(() => null);
      const result: SorImportReport | undefined = response.ok ? body : body?.report;
      if (result) setReport(result);
      if (!response.ok && !result) {
        const message = Array.isArray(body?.message) ? body.message.join(' ') : body?.message;
        return setProblem(typeof message === 'string' ? message : 'Could not import. Try again.');
      }
      if (response.ok && !dryRun) {
        setImported(`Imported: ${result!.created} added, ${result!.updated} changed, ${result!.unchanged} unchanged.`);
        setCsv('');
        setReport(null);
        router.refresh();
      }
    } catch {
      setProblem('Could not import. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function readFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 2_000_000) return setProblem('Choose a file under 2 MB.');
    setCsv(await file.text());
    setReport(null);
    setImported('');
  }

  return (
    <div className="stack g4">
      <section className="card">
        <div className="card-h">
          <h2 className="h3">Rates</h2>
        </div>
        {items.length === 0 ? (
          <p className="card-b muted">No rates match. Add one below or import a file.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Rates" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Rates</caption>
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Description</th>
                  <th scope="col">Unit</th>
                  <th scope="col">Rate</th>
                  <th scope="col">Recorded as</th>
                  {!readOnly && <th scope="col">Action</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      {item.code} {!item.active && <span className="badge outline">Retired</span>}
                    </td>
                    <td>
                      {item.description}
                      {(item.trade || item.category) && (
                        <div className="sm muted">{[item.trade, item.category].filter(Boolean).join(' · ')}</div>
                      )}
                    </td>
                    <td>{item.unit}</td>
                    <td>{contractMoney(item.rateMinor, item.currency)}</td>
                    <td>{KIND_LABELS[item.costKind]}</td>
                    {!readOnly && (
                      <td>
                        <Button
                          size="sm"
                          onClick={() => {
                            setEditing(item.id);
                            setForm({
                              code: item.code,
                              description: item.description,
                              unit: item.unit,
                              rate: minorToMoney(item.rateMinor, digits),
                              trade: item.trade ?? '',
                              category: item.category ?? '',
                              costKind: item.costKind,
                              active: item.active,
                            });
                            setProblem('');
                          }}
                        >
                          Edit<span className="sr-only"> {item.code}</span>
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {!readOnly && (
        <>
          <section className="card">
            <div className="card-h">
              <h2 className="h3">{editing ? 'Edit a rate' : 'Add a rate'}</h2>
            </div>
            <form
              className="card-b stack g3"
              onSubmit={(event) => void submit(event)}
              aria-label={editing ? 'Edit a rate' : 'Add a rate'}
            >
              <div className={styles.form}>
                <label className="field">
                  <span className="label">Code</span>
                  <input
                    className={styles.control}
                    required
                    maxLength={40}
                    value={form.code}
                    onChange={(e) => set('code', e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="label">Description</span>
                  <input
                    className={styles.control}
                    required
                    maxLength={300}
                    value={form.description}
                    onChange={(e) => set('description', e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="label">Unit</span>
                  <input
                    className={styles.control}
                    required
                    maxLength={20}
                    value={form.unit}
                    onChange={(e) => set('unit', e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="label">Rate ({currency})</span>
                  <input
                    className={styles.control}
                    inputMode="decimal"
                    required
                    placeholder="48.90"
                    value={form.rate}
                    onChange={(e) => set('rate', e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="label">Trade</span>
                  <input
                    className={styles.control}
                    maxLength={60}
                    value={form.trade}
                    onChange={(e) => set('trade', e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="label">Category</span>
                  <input
                    className={styles.control}
                    maxLength={60}
                    value={form.category}
                    onChange={(e) => set('category', e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="label">Recorded on a job as</span>
                  <select
                    className={styles.control}
                    value={form.costKind}
                    onChange={(e) => set('costKind', e.target.value as SorCostKind)}
                  >
                    {SOR_COST_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {KIND_LABELS[kind]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {editing && (
                <label className="row g2">
                  <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} />
                  <span>In use (clear to retire it)</span>
                </label>
              )}
              {problem && (
                <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
                  {problem}
                </p>
              )}
              <div className="row g2">
                <Button type="submit" variant="primary" disabled={busy}>
                  {editing ? 'Save rate' : 'Add rate'}
                </Button>
                {editing && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setEditing(null);
                      setForm(BLANK);
                      setProblem('');
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          </section>

          <section className="card">
            <div className="card-h">
              <h2 className="h3">Import rates from a file</h2>
            </div>
            <div className="card-b stack g3">
              <p className="sm muted">
                A CSV file with a first row naming the columns: {SOR_IMPORT_COLUMNS.join(', ')}. Code, description, unit
                and rate are needed. A code already in the schedule is updated. Check the file first: nothing is saved
                while it has a problem. You must hold the right to use the rates you import: none are supplied here.
              </p>
              <label className="field">
                <span className="label">Choose a CSV file</span>
                <input type="file" accept=".csv,text/csv" onChange={(e) => void readFile(e.target.files?.[0])} />
              </label>
              <label className="field">
                <span className="label">Or paste the rates</span>
                <textarea
                  className={styles.textarea}
                  value={csv}
                  placeholder={'code,description,unit,rate\nA101,Replace a tap washer,each,48.90'}
                  onChange={(e) => {
                    setCsv(e.target.value);
                    setReport(null);
                  }}
                />
              </label>
              <div className="row g2">
                <Button disabled={busy} onClick={() => void importFile(true)}>
                  Check the file
                </Button>
                <Button
                  variant="primary"
                  disabled={busy || !report || report.errors.length > 0}
                  onClick={() => void importFile(false)}
                >
                  Import
                </Button>
              </div>
              {report && (
                <div role="status" className="stack g2">
                  <p>
                    {report.errors.length === 0
                      ? `Ready: ${report.created} to add, ${report.updated} to change, ${report.unchanged} unchanged.`
                      : `${report.errors.length} ${report.errors.length === 1 ? 'problem' : 'problems'} found. Nothing has been imported.`}
                  </p>
                  {report.errors.length > 0 && (
                    <ul className="sm stack g2" aria-label="Problems found">
                      {report.errors.slice(0, 20).map((error, index) => (
                        <li key={index}>
                          Line {error.line}: {error.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {imported && <p role="status">{imported}</p>}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
