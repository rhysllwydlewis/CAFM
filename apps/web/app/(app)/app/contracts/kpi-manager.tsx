'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import {
  KPI_MEASURE_HELP,
  KPI_MEASURE_LABELS,
  KPI_MEASURE_UNIT,
  KPI_MEASURES,
  PPM_CRITICALITIES,
  PPM_CRITICALITY_LABELS,
  type KpiDefinition,
  type KpiMeasure,
} from '@fmstead/shared';
import { usePriorityName } from '@/components/priority-names';
import styles from './contracts.module.css';

interface Form {
  name: string;
  measure: KpiMeasure;
  target: string;
  comparison: 'at_least' | 'at_most';
  unit: 'percent' | 'rating' | 'number';
  priorities: number[];
  criticality: string[];
  graceDays: string;
  creditPercent: string;
  deducts: boolean;
  active: boolean;
}

const BLANK: Form = {
  name: '',
  measure: 'sla_fix',
  target: '90',
  comparison: 'at_least',
  unit: 'percent',
  priorities: [],
  criticality: [],
  graceDays: '',
  creditPercent: '',
  deducts: true,
  active: true,
};

const fromKpi = (kpi: KpiDefinition): Form => ({
  name: kpi.name,
  measure: kpi.measure,
  target: String(kpi.target),
  comparison: kpi.comparison,
  unit: kpi.unit,
  priorities: kpi.config.priorities ?? [],
  criticality: kpi.config.criticality ?? [],
  graceDays: kpi.config.graceDays === undefined ? '' : String(kpi.config.graceDays),
  creditPercent: kpi.creditBps === null ? '' : String(kpi.creditBps / 100),
  deducts: kpi.deducts,
  active: kpi.active,
});

/** The KPIs a contract is held to: add, change or retire them. Results already kept are never rewritten. */
export function KpiManager({ contractId, kpis }: { contractId: string; kpis: KpiDefinition[] }) {
  const router = useRouter();
  const priorityName = usePriorityName();
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(BLANK);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => ({ ...current, [key]: value }));
  const toggle = <T extends string | number>(list: T[], value: T): T[] =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  const isJob = form.measure.startsWith('sla_');
  const isPpm = form.measure === 'ppm_on_time';
  const isManual = form.measure === 'manual';

  function chooseMeasure(measure: KpiMeasure) {
    setForm((current) => ({
      ...current,
      measure,
      unit: measure === 'manual' ? current.unit : KPI_MEASURE_UNIT[measure],
      comparison: measure === 'manual' ? current.comparison : 'at_least',
      target: measure === 'csat' && Number(current.target) > 5 ? '4.2' : current.target,
      priorities: measure.startsWith('sla_') ? current.priorities : [],
      criticality: measure === 'ppm_on_time' ? current.criticality : [],
      graceDays: measure === 'ppm_on_time' ? current.graceDays : '',
    }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    const target = Number(form.target);
    if (form.target.trim() === '' || !Number.isFinite(target)) return setProblem('Enter the target as a number.');
    const credit = form.creditPercent.trim() === '' ? null : Math.round(Number(form.creditPercent) * 100);
    if (credit !== null && (!Number.isFinite(credit) || credit < 0 || credit > 10_000)) {
      return setProblem('Enter the credit as a percentage of the monthly fee, such as 0.45.');
    }
    const grace = form.graceDays.trim() === '' ? undefined : Number(form.graceDays);
    if (grace !== undefined && (!Number.isInteger(grace) || grace < 0 || grace > 30)) {
      return setProblem('Enter days of grace as a whole number up to 30.');
    }
    setBusy(true);
    let response: Response;
    try {
      response = await fetch(`/api/contracts/${contractId}/kpis${editing ? '/' + editing : ''}`, {
        method: editing ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          measure: form.measure,
          config: {
            ...(isJob && form.priorities.length ? { priorities: form.priorities } : {}),
            ...(isPpm && form.criticality.length ? { criticality: form.criticality } : {}),
            ...(isPpm && grace !== undefined ? { graceDays: grace } : {}),
          },
          target,
          comparison: form.comparison,
          unit: form.unit,
          creditBps: credit,
          deducts: form.deducts,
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

  return (
    <div className="stack g4">
      <section className="card">
        <div className="card-h">
          <h2 className="h3">KPIs</h2>
        </div>
        {kpis.length === 0 ? (
          <p className="card-b muted">No KPIs yet. Add the first below.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="KPIs" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">KPIs</caption>
              <thead>
                <tr>
                  <th scope="col">KPI</th>
                  <th scope="col">Measures</th>
                  <th scope="col">Target</th>
                  <th scope="col">Credit</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {kpis.map((kpi) => (
                  <tr key={kpi.id}>
                    <td>
                      {kpi.name} {!kpi.active && <span className="badge outline">Retired</span>}
                    </td>
                    <td>{KPI_MEASURE_LABELS[kpi.measure]}</td>
                    <td>
                      {kpi.comparison === 'at_most' ? 'Up to ' : ''}
                      {kpi.target}
                      {kpi.unit === 'percent' ? '%' : ''}
                    </td>
                    <td>{!kpi.deducts ? 'None' : kpi.creditBps === null ? 'Contract’s' : `${kpi.creditBps / 100}%`}</td>
                    <td>
                      <Button
                        size="sm"
                        onClick={() => {
                          setEditing(kpi.id);
                          setForm(fromKpi(kpi));
                          setProblem('');
                        }}
                      >
                        Edit<span className="sr-only"> {kpi.name}</span>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-h">
          <h2 className="h3">{editing ? 'Edit KPI' : 'Add a KPI'}</h2>
        </div>
        <form
          className="card-b stack g4"
          onSubmit={(event) => void submit(event)}
          aria-label={editing ? 'Edit KPI' : 'Add a KPI'}
        >
          <div className={styles.form}>
            <label className="field">
              <span className="label">Name</span>
              <input
                className={styles.control}
                required
                maxLength={120}
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
              />
            </label>
            <label className="field">
              <span className="label">What it measures</span>
              <select
                className={styles.control}
                value={form.measure}
                onChange={(e) => chooseMeasure(e.target.value as KpiMeasure)}
              >
                {KPI_MEASURES.map((measure) => (
                  <option key={measure} value={measure}>
                    {KPI_MEASURE_LABELS[measure]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="label">
                Target{form.unit === 'percent' ? ' (%)' : form.unit === 'rating' ? ' (out of 5)' : ''}
              </span>
              <input
                className={styles.control}
                inputMode="decimal"
                value={form.target}
                onChange={(e) => set('target', e.target.value)}
              />
            </label>
            <label className="field">
              <span className="label">Credit if missed (% of the monthly fee)</span>
              <input
                className={styles.control}
                inputMode="decimal"
                placeholder="The contract’s"
                value={form.creditPercent}
                onChange={(e) => set('creditPercent', e.target.value)}
              />
            </label>
          </div>
          <p className="sm muted">{KPI_MEASURE_HELP[form.measure]}</p>

          {isManual && (
            <div className={styles.form}>
              <label className="field">
                <span className="label">Unit</span>
                <select
                  className={styles.control}
                  value={form.unit}
                  onChange={(e) => set('unit', e.target.value as Form['unit'])}
                >
                  <option value="percent">Percent</option>
                  <option value="rating">Rating out of 5</option>
                  <option value="number">A number</option>
                </select>
              </label>
              <label className="field">
                <span className="label">The target is</span>
                <select
                  className={styles.control}
                  value={form.comparison}
                  onChange={(e) => set('comparison', e.target.value as Form['comparison'])}
                >
                  <option value="at_least">A level to reach</option>
                  <option value="at_most">A limit not to go over</option>
                </select>
              </label>
            </div>
          )}

          {isJob && (
            <fieldset className="row wrap g3">
              <legend className="label">Only jobs of these priorities (none ticked means all)</legend>
              {[1, 2, 3, 4].map((priority) => (
                <label className="row g2" key={priority}>
                  <input
                    type="checkbox"
                    checked={form.priorities.includes(priority)}
                    onChange={() => set('priorities', toggle(form.priorities, priority))}
                  />
                  <span>{priorityName(priority)}</span>
                </label>
              ))}
            </fieldset>
          )}

          {isPpm && (
            <>
              <fieldset className="row wrap g3">
                <legend className="label">Only schedules of this criticality (none ticked means all)</legend>
                {PPM_CRITICALITIES.map((criticality) => (
                  <label className="row g2" key={criticality}>
                    <input
                      type="checkbox"
                      checked={form.criticality.includes(criticality)}
                      onChange={() => set('criticality', toggle(form.criticality, criticality))}
                    />
                    <span>{PPM_CRITICALITY_LABELS[criticality]}</span>
                  </label>
                ))}
              </fieldset>
              <label className="field" style={{ maxWidth: 260 }}>
                <span className="label">Days of grace after the due day</span>
                <input
                  className={styles.control}
                  inputMode="numeric"
                  value={form.graceDays}
                  onChange={(e) => set('graceDays', e.target.value)}
                />
              </label>
            </>
          )}

          <label className="row g2">
            <input type="checkbox" checked={form.deducts} onChange={(e) => set('deducts', e.target.checked)} />
            <span>Missing it costs a service credit</span>
          </label>
          {editing && (
            <label className="row g2">
              <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} />
              <span>In use (clear to retire it from new months)</span>
            </label>
          )}
          {problem && (
            <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
              {problem}
            </p>
          )}
          <div className="row g2">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? 'Saving…' : editing ? 'Save KPI' : 'Add KPI'}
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
    </div>
  );
}
