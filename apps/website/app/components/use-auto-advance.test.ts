import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAutoAdvance } from './use-auto-advance';

function mockMatchMedia(reducedMotion: boolean): void {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reducedMotion && query === '(prefers-reduced-motion: reduce)',
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
    onchange: null,
  })) as unknown as typeof window.matchMedia;
}

describe('useAutoAdvance', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockMatchMedia(false);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts at index 0', () => {
    const { result } = renderHook(() => useAutoAdvance(6, 2600));
    expect(result.current.active).toBe(0);
  });

  it('advances one step after intervalMs elapses, wrapping at count', () => {
    const { result } = renderHook(() => useAutoAdvance(6, 2600));

    act(() => {
      vi.advanceTimersByTime(2600);
    });
    expect(result.current.active).toBe(1);

    // wrap: from index 5, one more tick goes back to 0.
    act(() => {
      vi.advanceTimersByTime(2600 * 5);
    });
    expect(result.current.active).toBe(0);
  });

  it('jumpTo sets the active index immediately and restarts the timer', () => {
    const { result } = renderHook(() => useAutoAdvance(6, 2600));

    act(() => {
      result.current.jumpTo(4);
    });
    expect(result.current.active).toBe(4);

    // Timer was restarted by jumpTo -- 2599ms after the jump is not enough
    // for another advance, even though it would have been enough time
    // since the hook first mounted.
    act(() => {
      vi.advanceTimersByTime(2599);
    });
    expect(result.current.active).toBe(4);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.active).toBe(5);
  });

  it('pause stops advancing and resume continues it', () => {
    const { result } = renderHook(() => useAutoAdvance(6, 2600));

    act(() => {
      result.current.pause();
    });
    act(() => {
      vi.advanceTimersByTime(2600 * 3);
    });
    expect(result.current.active).toBe(0);

    act(() => {
      result.current.resume();
    });
    act(() => {
      vi.advanceTimersByTime(2600);
    });
    expect(result.current.active).toBe(1);
  });

  it('never advances when prefers-reduced-motion is set', () => {
    mockMatchMedia(true);
    const { result } = renderHook(() => useAutoAdvance(6, 2600));

    act(() => {
      vi.advanceTimersByTime(2600 * 10);
    });
    expect(result.current.active).toBe(0);
  });

  it('mounts at 0 (matching prerendered HTML), then jumps to reducedMotionInitial post-mount under reduced motion, and never changes after', () => {
    mockMatchMedia(true);
    const { result } = renderHook(() => useAutoAdvance(6, 2600, { reducedMotionInitial: 3 }));

    // The reduced-motion jump runs in a `useEffect` (post-hydration), not
    // the `useState` initializer -- flush effects with an empty `act` to
    // simulate the tick after mount/hydration completes.
    act(() => {});
    expect(result.current.active).toBe(3);

    act(() => {
      vi.advanceTimersByTime(2600 * 10);
    });
    expect(result.current.active).toBe(3);
  });

  it('ignores reducedMotionInitial when reduced motion is not set (starts at 0)', () => {
    const { result } = renderHook(() => useAutoAdvance(6, 2600, { reducedMotionInitial: 3 }));
    expect(result.current.active).toBe(0);
  });

  it('clears the interval on unmount', () => {
    const clearSpy = vi.spyOn(globalThis, 'clearInterval');
    const { unmount } = renderHook(() => useAutoAdvance(6, 2600));

    unmount();

    expect(clearSpy).toHaveBeenCalled();
    clearSpy.mockRestore();
  });
});
