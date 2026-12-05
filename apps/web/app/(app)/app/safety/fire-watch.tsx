'use client';

import { useEffect, useState } from 'react';
import { when } from './format';

/** Whole minutes and seconds left, as "12 min 05 s". */
function left(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return `${minutes} min ${seconds} s`;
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
  const remaining = now == null ? null : new Date(endsAt).getTime() - now;
  return (
    <>
      <p>
        {minutes} minutes after the work is complete. Ends {when(endsAt)}.
      </p>
      {remaining != null && (
        <p role="timer" aria-live="off" data-testid="fire-watch-countdown">
          <strong>{remaining > 0 ? `${left(remaining)} left` : 'Fire watch is over'}</strong>
        </p>
      )}
    </>
  );
}
