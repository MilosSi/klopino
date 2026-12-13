import { act, renderHook, waitFor } from '@testing-library/react-native';
import { getItem, setItem } from './storage';
import { useSendCooldown } from './send-cooldown';

jest.mock('./storage');

const mockGetItem = jest.mocked(getItem);
const mockSetItem = jest.mocked(setItem);

// Each test gets its OWN storage key: the hook keeps an in-memory seed keyed
// by storageKey at module scope (module-under-test is imported once for the
// whole file), so reusing one key across tests would leak a start() from an
// earlier test into a later one's "starts at 0" assertion.
let keyCounter = 0;
let KEY: string;

describe('useSendCooldown', () => {
  let store: Record<string, string>;

  beforeEach(() => {
    KEY = `test.cooldown.${keyCounter++}`;
    store = {};
    mockGetItem.mockImplementation(async (k) => store[k] ?? null);
    mockSetItem.mockImplementation(async (k, v) => {
      store[k] = v;
    });
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('starts at 0 with nothing stored', async () => {
    const { result } = await renderHook(() => useSendCooldown(KEY, 60_000));
    await waitFor(() => expect(mockGetItem).toHaveBeenCalledWith(KEY));
    expect(result.current.remaining).toBe(0);
  });

  it('start() persists a timestamp and counts down each second', async () => {
    const { result } = await renderHook(() => useSendCooldown(KEY, 60_000));
    await waitFor(() => expect(mockGetItem).toHaveBeenCalledWith(KEY));

    await act(async () => {
      result.current.start();
    });
    expect(result.current.remaining).toBe(60);
    expect(mockSetItem).toHaveBeenCalledWith(KEY, expect.stringMatching(/^\d+$/));

    await act(async () => {
      jest.advanceTimersByTime(2_000);
    });
    expect(result.current.remaining).toBe(58);
  });

  it('resumes the countdown from a timestamp stored by a previous mount', async () => {
    store[KEY] = String(Date.now() - 30_000);
    const { result } = await renderHook(() => useSendCooldown(KEY, 60_000));
    await waitFor(() => expect(result.current.remaining).toBe(30));
  });

  it('an expired stored timestamp resolves to 0 remaining', async () => {
    store[KEY] = String(Date.now() - 61_000);
    const { result } = await renderHook(() => useSendCooldown(KEY, 60_000));
    await waitFor(() => expect(mockGetItem).toHaveBeenCalledWith(KEY));
    // Value-based barrier tied to the actual async read completing — not
    // just being CALLED, which happens synchronously and would pass
    // trivially even before the promise settles (the previous version of
    // this test could pass on the hook's untouched initial value alone).
    // Awaiting the exact promise the mock returned proves the read itself
    // has resolved before we flush React and assert.
    await mockGetItem.mock.results.at(-1)?.value;
    await act(async () => {});
    expect(result.current.remaining).toBe(0);
  });

  it('clamps a future/skewed stored timestamp to at most one cooldown period', async () => {
    store[KEY] = String(Date.now() + 10 * 60_000);
    const { result } = await renderHook(() => useSendCooldown(KEY, 60_000));
    await waitFor(() => expect(result.current.remaining).toBeGreaterThan(0));
    expect(result.current.remaining).toBeLessThanOrEqual(60);

    // The lockout itself must be bounded to one period, not just the label:
    // even though the stored timestamp is 10 minutes in the future, the
    // button must be unlocked well before the clock catches up to it.
    await act(async () => {
      jest.advanceTimersByTime(61_000);
    });
    expect(result.current.remaining).toBe(0);
  });

  it('clears the interval once the cooldown expires (no leaked timer)', async () => {
    // The RNTL test renderer schedules timers of its own (unrelated to this
    // hook), so we don't assert on the global timer count — instead we spy
    // on setInterval/clearInterval to prove OUR interval specifically gets
    // torn down once remaining hits 0.
    const setIntervalSpy = jest.spyOn(global, 'setInterval');
    const clearIntervalSpy = jest.spyOn(global, 'clearInterval');

    const { result } = await renderHook(() => useSendCooldown(KEY, 60_000));
    await waitFor(() => expect(mockGetItem).toHaveBeenCalledWith(KEY));

    await act(async () => {
      result.current.start();
    });
    expect(result.current.remaining).toBe(60);
    const ourIntervalId = setIntervalSpy.mock.results.at(-1)?.value;
    expect(ourIntervalId).toBeDefined();

    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });
    expect(result.current.remaining).toBe(0);
    expect(clearIntervalSpy).toHaveBeenCalledWith(ourIntervalId);

    setIntervalSpy.mockRestore();
    clearIntervalSpy.mockRestore();
  });

  it('a rejected storage read leaves the cooldown enabled, and start() still works after', async () => {
    mockGetItem.mockRejectedValueOnce(new Error('keychain unavailable'));
    const { result } = await renderHook(() => useSendCooldown(KEY, 60_000));
    await waitFor(() => expect(mockGetItem).toHaveBeenCalledWith(KEY));
    await act(async () => {});
    expect(result.current.remaining).toBe(0);

    await act(async () => {
      result.current.start();
    });
    expect(result.current.remaining).toBe(60);
  });

  it('a non-numeric stored value is ignored (remaining 0)', async () => {
    store[KEY] = 'not-a-number';
    const { result } = await renderHook(() => useSendCooldown(KEY, 60_000));
    await waitFor(() => expect(mockGetItem).toHaveBeenCalledWith(KEY));
    await mockGetItem.mock.results.at(-1)?.value;
    await act(async () => {});
    expect(result.current.remaining).toBe(0);
  });

  it('a second start() during an active cooldown re-arms the full duration', async () => {
    const { result } = await renderHook(() => useSendCooldown(KEY, 60_000));
    await waitFor(() => expect(mockGetItem).toHaveBeenCalledWith(KEY));

    await act(async () => {
      result.current.start();
    });
    expect(result.current.remaining).toBe(60);

    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    expect(result.current.remaining).toBe(30);

    await act(async () => {
      result.current.start();
    });
    expect(result.current.remaining).toBe(60);
  });

  it('a remount right after start(), with the storage read still pending, is instantly correct (no bypass window)', async () => {
    const { result, unmount } = await renderHook(() => useSendCooldown(KEY, 60_000));
    await waitFor(() => expect(mockGetItem).toHaveBeenCalledWith(KEY));

    await act(async () => {
      result.current.start();
    });
    expect(result.current.remaining).toBe(60);
    await unmount();

    // Simulate a slow keychain read on the remount: getItem never resolves
    // during this assertion window. Without the module-level seed, the
    // remounted hook would start at `sentAt = null` (button enabled) and a
    // fast tap could slip through before the read ever settles.
    mockGetItem.mockImplementation(() => new Promise(() => {}));
    const { result: remounted } = await renderHook(() => useSendCooldown(KEY, 60_000));
    expect(remounted.current.remaining).toBeGreaterThan(0);
  });
});
