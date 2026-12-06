'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { LoginResponse, OrganisationOption } from '@fmstead/shared';
import { Icon } from '@fmstead/ui';
import { postJson } from '@/lib/client';

/**
 * "Working for": a contractor with one login for several organisations moves between them here. It uses the same
 * sign-in call as the organisation picker, so the session is renewed for the chosen organisation.
 */
export function OrganisationSwitch({
  organisations,
  current,
}: {
  organisations: OrganisationOption[];
  current: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(membershipId: string) {
    setBusy(membershipId);
    setError(null);
    const res = await postJson('/auth/select-organisation', { membershipId });
    if (res.ok) {
      const body = (await res.json()) as LoginResponse;
      router.push(body.status === 'signed_in' ? body.landingPage : '/login');
      router.refresh();
      // The landing page can be this same route, which keeps this component mounted, so free the buttons again.
      setBusy(null);
      return;
    }
    setBusy(null);
    setError(res.status === 401 ? 'Your session has ended. Sign in again.' : 'Something went wrong. Try again.');
  }

  return (
    <div className="row g2 wrap" role="group" aria-label="Working for">
      <span className="muted">Working for</span>
      {organisations.map((o) => (
        <button
          key={o.membershipId}
          type="button"
          className={`btn sm ${o.membershipId === current ? 'primary' : ''}`}
          aria-current={o.membershipId === current ? 'true' : undefined}
          disabled={busy !== null || o.membershipId === current}
          onClick={() => choose(o.membershipId)}
        >
          {o.tenantName}
        </button>
      ))}
      {error && (
        <span className="callout danger" role="alert">
          <Icon name="warning" /> {error}
        </span>
      )}
    </div>
  );
}
