import { useCallback, useEffect, useReducer, useState } from 'react';
import { getItem, setItem } from './storage';

// Per-storageKey seed of the last known send moment, kept at module scope.
// Storage (SecureStore/keychain) is async, so on a cold start or a slow
// keychain read the hook would otherwise start at `sentAt = null` (button
// enabled) until the read resolves — a fast tap could slip through, and a
// late-resolving read could clobber a `start()` that already fired in this
// session. The in-memory map makes a REMOUNT within the same app session
// (e.g. navigating away and back) instantly correct without waiting on
// storage; storage itself is what survives an actual app restart, where this
// module is freshly loaded and the map starts empty again.
const lastSentAtByKey = new Map<string, number>();

function lastSentAtFor(storageKey: string): number | null {
  return lastSentAtByKey.get(storageKey) ?? null;
}

function computeRemaining(sentAt: number | null, durationMs: number): number {
  if (sentAt === null) return 0;
  const left = Math.max(sentAt + durationMs - Date.now(), 0);
  return Math.ceil(left / 1000);
}

/**
 * Resend cooldown persisted as the SEND MOMENT (epoch ms) via ./storage, so it
 * survives navigation and app restarts; remaining seconds are recomputed from
 * the stored timestamp each tick — remounting cannot reset the clock. UX only,
 * not a security boundary: the real limits are enforced server-side (per-IP
 * throttle + per-email reset-mail cap). A stored timestamp ahead of the clock
 * (skew, tampering) is clamped to now at read time, bounding the lockout to
 * one cooldown period.
 */
export function useSendCooldown(
  storageKey: string,
  durationMs: number,
): { remaining: number; start: () => void } {
  const [sentAt, setSentAt] = useState<number | null>(() => lastSentAtFor(storageKey));
  // Monotonic re-render trigger for the 1s tick — the value itself is never
  // read (computeRemaining calls Date.now() directly), so a same-millisecond
  // bail-out (as a `now` state could produce) doesn't matter here.
  const [, tick] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    let cancelled = false;
    getItem(storageKey)
      .then((raw) => {
        if (cancelled || raw === null) return;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) return;
        // Clamp a future/skewed timestamp to `now` ONCE, right here at read
        // time — never inside the per-tick computation, where `now` keeps
        // moving and a `min(sentAt, now)` would track it forever, pinning
        // `remaining` at `durationMs` for as long as the stored value stays
        // in the future.
        const clamped = Math.min(parsed, Date.now());
        // A same-session start() (or an earlier mount) may already have
        // seeded a value at least as recent as what storage just returned —
        // never let a late-resolving read clobber a fresher in-memory value.
        const current = lastSentAtFor(storageKey);
        if (current !== null && current >= clamped) return;
        lastSentAtByKey.set(storageKey, clamped);
        setSentAt(clamped);
      })
      .catch(() => {
        // Unreadable storage — cooldown just stays at its in-memory seed.
      });
    return () => {
      cancelled = true;
    };
  }, [storageKey]);

  const remaining = computeRemaining(sentAt, durationMs);

  useEffect(() => {
    if (sentAt === null || computeRemaining(sentAt, durationMs) <= 0) return;
    const timer = setInterval(() => {
      const left = computeRemaining(sentAt, durationMs);
      tick();
      if (left === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [sentAt, durationMs]);

  const start = useCallback(() => {
    const at = Date.now();
    lastSentAtByKey.set(storageKey, at);
    setSentAt(at);
    void setItem(storageKey, String(at)).catch(() => {
      // Storage unavailable — cooldown then only lives for this mount/session
      // (the module-level seed above still covers same-session remounts).
    });
  }, [storageKey]);

  return { remaining, start };
}
