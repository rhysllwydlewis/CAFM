'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { blankInvestigation, parseInvestigation, serialiseInvestigation, type Investigation } from '@fmstead/moisture';

const KEY = 'fmstead-moisture-investigation-v1';

/**
 * The investigation being worked on. It lives in this browser only: it is saved to local storage as the user types
 * and never sent anywhere. Storage can be missing or full (private windows), so every access is guarded and the tool
 * works the same without it.
 */
export function useInvestigation() {
  const [investigation, setInvestigationState] = useState<Investigation>(blankInvestigation);
  const [restored, setRestored] = useState(false);
  const [storageOk, setStorageOk] = useState(true);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(KEY);
      if (saved) {
        const parsed = parseInvestigation(saved);
        if (parsed.ok) setInvestigationState(parsed.value);
        else window.localStorage.setItem(`${KEY}-unreadable`, saved); // keep it rather than overwrite it with a blank one
      }
    } catch {
      setStorageOk(false);
    }
    setRestored(true);
  }, []);

  useEffect(() => {
    if (!restored) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      try {
        window.localStorage.setItem(KEY, serialiseInvestigation(investigation));
        setStorageOk(true);
      } catch {
        setStorageOk(false);
      }
    }, 400);
    return () => window.clearTimeout(timer.current);
  }, [investigation, restored]);

  // An example stops being an example once its readings are changed: from then on they are the user's own.
  const update = useCallback(
    (change: (inv: Investigation) => Investigation) =>
      setInvestigationState((inv) => {
        const next = change(inv);
        const readings = (i: Investigation) =>
          JSON.stringify([i.inside, i.outside, i.surfaces, i.pressureHpa, i.meter, i.logger]);
        return inv.example && readings(inv) !== readings(next) ? { ...next, example: false } : next;
      }),
    [],
  );
  const replace = useCallback((inv: Investigation) => setInvestigationState(inv), []);
  const clearSaved = useCallback(() => {
    try {
      window.localStorage.removeItem(KEY);
    } catch {
      /* nothing to clear */
    }
  }, []);

  return { investigation, update, replace, restored, storageOk, clearSaved };
}
