import { afterEach, describe, expect, it } from 'vitest';
import { readStoredValue } from './storage';

describe('readStoredValue', () => {
  afterEach(() => localStorage.clear());

  it('reads the current key', () => {
    localStorage.setItem('klopino.example', 'current');
    expect(readStoredValue('klopino.example', 'old.example')).toBe('current');
  });

  it('moves a value saved under the legacy key to the current key', () => {
    localStorage.setItem('old.example', 'legacy');
    expect(readStoredValue('klopino.example', 'old.example')).toBe('legacy');
    expect(localStorage.getItem('klopino.example')).toBe('legacy');
    expect(localStorage.getItem('old.example')).toBeNull();
  });

  it('prefers the current key and drops the legacy one', () => {
    localStorage.setItem('klopino.example', 'current');
    localStorage.setItem('old.example', 'legacy');
    expect(readStoredValue('klopino.example', 'old.example')).toBe('current');
    expect(localStorage.getItem('old.example')).toBeNull();
  });

  it('returns null when neither key is set', () => {
    expect(readStoredValue('klopino.example', 'old.example')).toBeNull();
  });
});
