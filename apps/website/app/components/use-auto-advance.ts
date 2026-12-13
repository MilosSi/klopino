/**
 * Shared auto-advance timer used by both the story stage (2600ms) and
 * the "Za restorane" morph widget (2200ms). Wraps `0..count-1`, restarts its
 * interval whenever `jumpTo` is called (the story's click-to-jump
 * behavior), can be paused/resumed (the story's hover-pause), and clears
 * its interval on unmount.
 *
 * `prefers-reduced-motion: reduce` is read once per timer setup (mount, or
 * whenever `count`/`intervalMs`/`jumpTo` re-arm the interval) rather than
 * on every tick. In practice this
 * is indistinguishable for a page load, but it means a preference flipped
 * mid-session while the interval is already running takes effect on the
 * next setup, not instantly. Given how rarely the OS-level setting changes
 * mid-session, and that any interaction (click-to-jump) re-arms it anyway,
 * this is acceptable.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

export interface UseAutoAdvanceResult {
  /** Currently active index, 0..count-1. */
  active: number;
  /** Jump to an index immediately and restart the auto-advance timer. */
  jumpTo: (index: number) => void;
  /** Suspend auto-advance (e.g. on stage `mouseenter`) without losing position. */
  pause: () => void;
  /** Resume auto-advance (e.g. on stage `mouseleave`). */
  resume: () => void;
}

export interface UseAutoAdvanceOptions {
  /**
   * Under `prefers-reduced-motion: reduce`, `active` initializes to this
   * index instead of 0 (/partneri "Reduced motion": a
   * sequence that never animates should still land on its finished state,
   * not look stuck at step one). Defaults to 0 for callers that
   * don't pass this (e.g. the homepage story/morph widgets, which have no
   * such requirement). No interval runs under reduced motion either way.
   */
  reducedMotionInitial?: number;
}

export function useAutoAdvance(
  count: number,
  intervalMs: number,
  options: UseAutoAdvanceOptions = {},
): UseAutoAdvanceResult {
  const { reducedMotionInitial = 0 } = options;
  // Always mounts at 0 -- same class of SSG constraint as the reveal gate in
  // html.js. This page is prerendered, and `prefersReducedMotion()` reads
  // `window.matchMedia`, which does not exist during prerender (it falls
  // back to `false` there). Reading it in the `useState` initializer would
  // bake "not reduced" into the prerendered HTML forever, while a
  // reduced-motion client's very first render would compute `true` --
  // React would then detect the mismatch between server and client markup
  // at hydration. Initializing to 0 unconditionally keeps the first client
  // render identical to the prerendered HTML; the actual reduced-motion
  // jump happens in the effect below, which only runs post-hydration.
  const [active, setActive] = useState(0);
  const pausedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    clearTimer();
    if (prefersReducedMotion()) return;
    timerRef.current = setInterval(() => {
      if (pausedRef.current) return;
      setActive((current) => (current + 1) % count);
    }, intervalMs);
  }, [clearTimer, count, intervalMs]);

  useEffect(() => {
    startTimer();
    return clearTimer;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- startTimer/clearTimer are stable for a given (count, intervalMs); re-running on their identity would restart the timer every render.
  }, [count, intervalMs]);

  // Post-hydration reduced-motion jump (see the `useState(0)` comment above):
  // runs once mounted, after the server/client markup has already matched,
  // and moves reduced-motion users straight to their finished state. No
  // interval is ever started for them (see `startTimer` above), so this is
  // the only state change such users see.
  useEffect(() => {
    if (reducedMotionInitial && prefersReducedMotion()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- deliberate one-time post-hydration correction (not state synced from an external system on every render): `active` must start at 0 so the first client render matches the prerendered HTML (see comment above), then jump exactly once here for reduced-motion users. The lint rule's "cascading renders" concern doesn't apply -- this fires at most once per (mount, reducedMotionInitial) pair, never in a loop with other effects.
      setActive(reducedMotionInitial);
    }
  }, [reducedMotionInitial]);

  const jumpTo = useCallback(
    (index: number) => {
      setActive(index);
      startTimer();
    },
    [startTimer],
  );

  const pause = useCallback(() => {
    pausedRef.current = true;
  }, []);

  const resume = useCallback(() => {
    pausedRef.current = false;
  }, []);

  return { active, jumpTo, pause, resume };
}
