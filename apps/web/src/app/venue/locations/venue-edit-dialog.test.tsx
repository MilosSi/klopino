import { describe, expect, it } from 'vitest';
import { validateDraft, type Draft } from './venue-edit-validation';

const BASE_DRAFT: Draft = {
  name: 'Vračar',
  type: 'BAKERY',
  address: 'Njegoševa 1, Beograd',
  lat: '44.8',
  lng: '20.47',
  fiscalArticleName: 'Klopino kesa',
  bagDescription: '',
};

describe('validateDraft — coordinates', () => {
  it('rejects a cleared lat field instead of silently saving 0,0 (Null Island)', () => {
    const result = validateDraft({ ...BASE_DRAFT, lat: '' });
    expect(result.errors.coords).toBe('lokali.err.coords');
    expect(result.request).toBeNull();
  });

  it('rejects a cleared lng field the same way', () => {
    const result = validateDraft({ ...BASE_DRAFT, lng: '' });
    expect(result.errors.coords).toBe('lokali.err.coords');
    expect(result.request).toBeNull();
  });

  it('accepts a valid draft and parses lat/lng as numbers', () => {
    const result = validateDraft(BASE_DRAFT);
    expect(result.errors).toEqual({});
    expect(result.request).not.toBeNull();
    expect(result.request?.lat).toBe(44.8);
    expect(result.request?.lng).toBe(20.47);
  });
});
