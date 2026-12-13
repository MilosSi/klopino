import { escapeLike } from './escape-like';

describe('escapeLike', () => {
  it('escapes %, _ and the escape char itself', () => {
    expect(escapeLike('100%')).toBe('100\\%');
    expect(escapeLike('a_b')).toBe('a\\_b');
    expect(escapeLike('back\\slash')).toBe('back\\\\slash');
    expect(escapeLike('%%%')).toBe('\\%\\%\\%');
  });

  it('leaves plain text untouched', () => {
    expect(escapeLike('Milica Jović')).toBe('Milica Jović');
    expect(escapeLike('')).toBe('');
  });
});
