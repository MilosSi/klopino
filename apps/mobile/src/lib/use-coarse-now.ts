import { useEffect, useState } from 'react';

/**
 * A COARSE ticking clock (30s) for list-level recomputation (the "Ističe
 * uskoro" shelf) — a 1s tick would re-render the whole Discovery list every
 * second for no visible gain.
 */
export function useCoarseNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
