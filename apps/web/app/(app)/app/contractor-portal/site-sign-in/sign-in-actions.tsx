'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { send } from '../../contractors/send';

type Position = { latitude: number; longitude: number } | null;

/** Asks the phone for its position once. Resolves null when it can't or the person says no. */
function whereAmI(): Promise<Position> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });
}

/** Signs in to a site or out of it. The API decides: the position is only read here, never judged. */
export function SignInButton({
  locationId,
  siteName,
  mode,
}: {
  locationId?: string;
  siteName: string;
  mode: 'in' | 'out';
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function run() {
    setBusy(true);
    setProblem('');
    const position = await whereAmI();
    const failed =
      mode === 'in'
        ? await send('/contractor-portal/site-visits/sign-in', 'POST', { locationId, position })
        : await send('/contractor-portal/site-visits/sign-out', 'POST', { position });
    setBusy(false);
    if (failed) return setProblem(failed);
    router.refresh();
  }

  return (
    <div className="stack g1">
      <Button type="button" variant={mode === 'in' ? 'primary' : 'secondary'} size="sm" disabled={busy} onClick={run}>
        {busy ? 'Checking…' : mode === 'in' ? 'Sign in' : 'Sign out'}
        <span className="sr-only">
          {' '}
          {mode === 'in' ? 'to' : 'of'} {siteName}
        </span>
      </Button>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
    </div>
  );
}
