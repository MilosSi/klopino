import {
  assertContentType,
  assertDimensions,
  assertSize,
} from './upload-constraints';
import { StorageError } from './storage.types';

function codeOf(fn: () => void): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof StorageError) return e.code;
    throw e;
  }
  throw new Error('expected a StorageError');
}

describe('assertContentType', () => {
  it('passes when no allowlist is given (any type)', () => {
    expect(() => assertContentType('application/zip', undefined)).not.toThrow();
  });
  it('passes when the type is allowed', () => {
    expect(() =>
      assertContentType('image/png', ['image/png', 'image/webp']),
    ).not.toThrow();
  });
  it('rejects a type outside the allowlist', () => {
    expect(codeOf(() => assertContentType('image/gif', ['image/png']))).toBe(
      'STORAGE_CONTENT_TYPE_NOT_ALLOWED',
    );
  });
});

describe('assertSize', () => {
  it('passes when no cap is given', () => {
    expect(() => assertSize(999_999_999, undefined)).not.toThrow();
  });
  it('passes exactly at the cap (boundary)', () => {
    expect(() => assertSize(1000, 1000)).not.toThrow();
  });
  it('rejects one byte over the cap', () => {
    expect(codeOf(() => assertSize(1001, 1000))).toBe('STORAGE_FILE_TOO_LARGE');
  });
});

describe('assertDimensions', () => {
  it('passes when no rule is given', () => {
    expect(() => assertDimensions(10, 10, undefined)).not.toThrow();
  });
  it('enforces min width/height at the boundary', () => {
    expect(() =>
      assertDimensions(200, 200, { minW: 200, minH: 200 }),
    ).not.toThrow();
    expect(codeOf(() => assertDimensions(199, 200, { minW: 200 }))).toBe(
      'STORAGE_DIMENSIONS_INVALID',
    );
  });
  it('enforces max width/height', () => {
    expect(codeOf(() => assertDimensions(2001, 100, { maxW: 2000 }))).toBe(
      'STORAGE_DIMENSIONS_INVALID',
    );
  });
  it('enforces a near-square aspect within tolerance', () => {
    expect(() =>
      assertDimensions(1000, 1100, { aspect: { ratio: 1, tolerance: 0.2 } }),
    ).not.toThrow();
    expect(
      codeOf(() =>
        assertDimensions(1000, 2000, { aspect: { ratio: 1, tolerance: 0.2 } }),
      ),
    ).toBe('STORAGE_DIMENSIONS_INVALID');
  });
});
