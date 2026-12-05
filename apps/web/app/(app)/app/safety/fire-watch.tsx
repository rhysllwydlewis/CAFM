'use client';

import { useEffect, useState } from 'react';
import { when } from './format';
import styles from './safety.module.css';

/** Time left as "00:42:18". */
function clock(ms: number) {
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
  const end = new Date(endsAt).getTime();
  const remaining = now == null ? null : end - now;
  const length = minutes * 60000;
  const elapsed =
    remaining == null || length <= 0
      ? 0
      : Math.min(100, Math.max(0, Math.round(((length - remaining) / length) * 100)));
  return (
    <>
      <p>
        {minutes} minutes after the work is complete. Ends {when(endsAt)}.
      </p>
      {remaining != null && (
        <div className={styles.watch}>
          <div className={styles.watchTime} role="timer" aria-live="off" data-testid="fire-watch-countdown">
            {remaining > 0 ? clock(remaining) : 'Over'}
            <span className="sr-only">{remaining > 0 ? ' left' : ': fire watch is over'}</span>
          </div>
          <div
            className={`bar ${remaining > 0 ? 'warning' : 'success'}`}
            role="progressbar"
            aria-label="Share of the fire watch elapsed"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={elapsed}
          >
            <i style={{ width: `${elapsed}%` }} />
          </div>
        </div>
      )}
    </>
  );
}
