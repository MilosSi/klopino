import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSendCooldown } from './send-cooldown';

const KEY = 'test.cooldown';

describe('useSendCooldown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts at 0 with no stored timestamp', () => {
    const { result } = renderHook(() => useSendCooldown(KEY, 60_000));
    expect(result.current.remaining).toBe(0);
  });

  it('start() persists a timestamp and counts down each second', () => {
    const { result } = renderHook(() => useSendCooldown(KEY, 60_000));
    act(() => result.current.start());
    expect(result.current.remaining).toBe(60);
    expect(localStorage.getItem(KEY)).not.toBeNull();
    act(() => vi.advanceTimersByTime(3_000));
    expect(result.current.remaining).toBe(57);
  });

  it('survives a remount (refresh): remaining is computed from the stored timestamp', () => {
    localStorage.setItem(KEY, String(Date.now() - 20_000));
    const { result } = renderHook(() => useSendCooldown(KEY, 60_000));
    expect(result.current.remaining).toBe(40);
  });

  it('expires to 0 and stays there', () => {
    localStorage.setItem(KEY, String(Date.now() - 61_000));
    const { result } = renderHook(() => useSendCooldown(KEY, 60_000));
    expect(result.current.remaining).toBe(0);
  });

  it('ticks live from 1 to 0 on expiry and clears the interval (no leaked timer)', () => {
    const { result } = renderHook(() => useSendCooldown(KEY, 60_000));
    act(() => result.current.start());
    expect(result.current.remaining).toBe(60);

    act(() => vi.advanceTimersByTime(60_000));

    expect(result.current.remaining).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clamps a future/skewed stored timestamp to at most one cooldown period', () => {
    localStorage.setItem(KEY, String(Date.now() + 10 * 60_000));
    const { result } = renderHook(() => useSendCooldown(KEY, 60_000));
    expect(result.current.remaining).toBeLessThanOrEqual(60);

    // The lockout itself must be bounded to one period, not just the label:
    // even though the stored timestamp is 10 minutes in the future, the
    // button must be unlocked well before the clock catches up to it.
    act(() => vi.advanceTimersByTime(61_000));
    expect(result.current.remaining).toBe(0);
  });

  it('tolerates unreadable storage (private mode): stays enabled', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const { result } = renderHook(() => useSendCooldown(KEY, 60_000));
    expect(result.current.remaining).toBe(0);
    spy.mockRestore();
  });
});
