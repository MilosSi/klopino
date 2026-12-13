import { useEffect, useState } from 'react';

/**
 * A ticking clock for countdowns/phase flips. Ticks only while `ticking` is
 * true (i.e. something on screen actually depends on the passing second).
 */
export function useNow(ticking: boolean, intervalMs = 1000): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!ticking) return undefined;
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [ticking, intervalMs]);

  return now;
}
