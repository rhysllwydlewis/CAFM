'use client';

import { useEffect, useState } from 'react';
import { when } from './format';

/** Time left as "00:42:18" (hours, minutes, seconds), as in the permit mockup. */
function left(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const part = (n: number) => String(n).padStart(2, '0');
  return `${part(Math.floor(total / 3600))}:${part(Math.floor((total % 3600) / 60))}:${part(total % 60)}`;
}

/**
 * Fire watch for a hot works permit. Before the work is complete it states the length; afterwards it counts down
 * to the end time so whoever keeps the watch knows when it is over. The clock only reads the browser's time, and
 * the API still decides whether the permit can close.
 */
export function FireWatch({ minutes, endsAt }: { minutes: number; endsAt: string | null }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    if (!endsAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [endsAt]);

  if (!endsAt) return <p>{minutes} minutes after the work is complete.</p>;
  const totalMs = minutes * 60000;
  const remaining = now == null ? null : new Date(endsAt).getTime() - now;
  const percent =
    remaining == null ? 0 : Math.min(100, Math.max(0, Math.round(((totalMs - remaining) / totalMs) * 100)));
  return (
    <>
      {remaining != null && (
        <div className="row g4">
          <div className="h1 num" role="timer" aria-live="off" data-testid="fire-watch-countdown">
            {remaining > 0 ? left(remaining) : 'Over'}
          </div>
          <div
            className="grow bar"
            role="progressbar"
            aria-label="Fire watch elapsed"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <i style={{ width: `${percent}%` }} />
          </div>
        </div>
      )}
      <p className="sm muted">
        {minutes} minutes after the work is complete. Ends {when(endsAt)}.
        {remaining != null && remaining <= 0 && ' The fire watch is over.'}
      </p>
    </>
  );
}
