'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import {
  SITE_FENCE_DEFAULT_METRES,
  SITE_FENCE_MAX_METRES,
  SITE_FENCE_MIN_METRES,
  type SiteAccessRuleView,
} from '@fmstead/shared';
import { send } from '../send';
import styles from '../../contracts/contracts.module.css';

/** Sets or removes a site's fence and induction rule. */
export function RuleForm({ locationId, rule }: { locationId: string; rule: SiteAccessRuleView | null }) {
  const router = useRouter();
  const [latitude, setLatitude] = useState(rule ? String(rule.latitude) : '');
  const [longitude, setLongitude] = useState(rule ? String(rule.longitude) : '');
  const [radius, setRadius] = useState(String(rule?.radiusMetres ?? SITE_FENCE_DEFAULT_METRES));
  const [days, setDays] = useState(rule?.inductionValidDays == null ? '' : String(rule.inductionValidDays));
  const [required, setRequired] = useState(rule?.inductionRequired ?? true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState('');

  async function run(action: () => Promise<string | null>, done: string) {
    setBusy(true);
    setProblem('');
    setSaved('');
    const failed = await action();
    setBusy(false);
    if (failed) return setProblem(failed);
    setSaved(done);
    router.refresh();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const lat = Number(latitude);
    const lon = Number(longitude);
    if (!latitude.trim() || !longitude.trim() || Number.isNaN(lat) || Number.isNaN(lon)) {
      return setProblem('Enter the latitude and longitude as numbers, such as 51.4816 and -3.1791.');
    }
    void run(
      () =>
        send(`/site-visits/rules/${locationId}`, 'PUT', {
          latitude: lat,
          longitude: lon,
          radiusMetres: Number(radius),
          inductionRequired: required,
          inductionValidDays: days.trim() ? Number(days) : null,
        }),
      'Rule saved.',
    );
  }

  return (
    <form className="card-b stack g3" onSubmit={submit} aria-label="Site rule">
      <div className={styles.form}>
        <label className="field">
          <span className="label">Latitude</span>
          <input
            className={styles.control}
            inputMode="decimal"
            value={latitude}
            onChange={(e) => setLatitude(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Longitude</span>
          <input
            className={styles.control}
            inputMode="decimal"
            value={longitude}
            onChange={(e) => setLongitude(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Fence radius (metres)</span>
          <input
            className={styles.control}
            type="number"
            min={SITE_FENCE_MIN_METRES}
            max={SITE_FENCE_MAX_METRES}
            value={radius}
            onChange={(e) => setRadius(e.target.value)}
          />
          <span className="sm muted">
            Between {SITE_FENCE_MIN_METRES} and {SITE_FENCE_MAX_METRES.toLocaleString('en-GB')}.
          </span>
        </label>
        <label className="field">
          <span className="label">Induction valid for (days)</span>
          <input
            className={styles.control}
            type="number"
            min={1}
            max={3650}
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
          <span className="sm muted">Leave empty if it never runs out.</span>
        </label>
      </div>
      <label className="row g2">
        <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />
        <span>Contractors need an induction before they sign in</span>
      </label>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      {saved && (
        <p className="sm" role="status">
          {saved}
        </p>
      )}
      <div className="row g2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save rule'}
        </Button>
        {rule && (
          <Button
            type="button"
            disabled={busy}
            onClick={() => void run(() => send(`/site-visits/rules/${locationId}`, 'DELETE'), 'Rule removed.')}
          >
            Remove rule
          </Button>
        )}
      </div>
    </form>
  );
}
