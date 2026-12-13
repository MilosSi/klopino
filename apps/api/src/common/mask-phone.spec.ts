import { describe, expect, it } from 'vitest';
import { maskPhone } from './mask-phone';

describe('maskPhone', () => {
  it('keeps only the first 5 and last 2 digits', () => {
    expect(maskPhone('+381601234512')).toBe('+3816•••••12');
  });
  it('fully masks a value too short to partially reveal', () => {
    expect(maskPhone('123')).toBe('•••••');
    // 7 chars: first 5 + last 2 would reveal the whole value — collapse instead.
    expect(maskPhone('1234567')).toBe('•••••');
  });
});
