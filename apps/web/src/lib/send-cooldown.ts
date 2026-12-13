import { useCallback, useEffect, useState } from 'react';

function readSentAt(storageKey: string): number | null {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw === null) return null;
    const sentAt = Number(raw);
    if (!Number.isFinite(sentAt)) return null;
    // Clamp a future/skewed timestamp to `now` ONCE, right here at the anchor
    // — never inside the per-tick calculation below, where `now` keeps moving
    // and a `min(sentAt, now)` would track it forever, pinning `remaining` at
    // `durationMs` for as long as the stored value stays in the future. A bad
    // stored value (clock skew, a hand-edited entry) must not lock the button
    // out for longer than one cooldown period from the moment it's observed.
    return Math.min(sentAt, Date.now());
  } catch {
    return null;
  }
}

function computeRemaining(sentAt: number | null, durationMs: number): number {
  if (sentAt === null) return 0;
  const left = Math.max(sentAt + durationMs - Date.now(), 0);
  return Math.ceil(left / 1000);
}

/**
 * Resend cooldown that survives navigation and refresh: the SEND MOMENT is
 * persisted (epoch ms in localStorage), and the remaining seconds are computed
 * from it on every tick — remounting cannot reset the clock. Storage access is
 * fully guarded: with no (or unreadable) stored value the button is simply
 * enabled.
 *
 * This is UX only, not a security boundary — the real limits are enforced
 * server-side (per-IP throttle + per-email reset-mail cap). This just stops
 * button-mashing and makes the limit visible.
 */
export function useSendCooldown(
  storageKey: string,
  durationMs: number,
): { remaining: number; start: () => void } {
  const [sentAt, setSentAt] = useState<number | null>(() => readSentAt(storageKey));
  const [remaining, setRemaining] = useState(() => computeRemaining(sentAt, durationMs));

  useEffect(() => {
    if (sentAt === null) return;
    const timer = setInterval(() => {
      const left = computeRemaining(sentAt, durationMs);
      setRemaining(left);
      if (left === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [sentAt, durationMs]);

  const start = useCallback(() => {
    const now = Date.now();
    try {
      localStorage.setItem(storageKey, String(now));
    } catch {
      // Private mode etc. — cooldown then only lives for this mount.
    }
    setSentAt(now);
    setRemaining(computeRemaining(now, durationMs));
  }, [storageKey, durationMs]);

  return { remaining, start };
}
