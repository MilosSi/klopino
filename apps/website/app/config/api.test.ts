import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiUrl } from './api';

describe('apiUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('falls back to the local dev API when VITE_API_URL is unset', () => {
    // No `.env` file ships in this repo (see `../vite-env.d.ts`'s comment),
    // so the test environment's VITE_API_URL is unset by default.
    expect(apiUrl()).toBe('http://localhost:3000');
  });

  it('reads VITE_API_URL when the environment provides one', () => {
    vi.stubEnv('VITE_API_URL', 'https://api.klopino.example');
    expect(apiUrl()).toBe('https://api.klopino.example');
  });
});
