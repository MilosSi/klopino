import { describe, expect, it } from 'vitest';
import { loader } from './sitemap';

describe('sitemap.xml', () => {
  it('contains all 6 URLs with hreflang alternates', async () => {
    const response = loader();
    expect(response.headers.get('Content-Type')).toBe('application/xml');
    const xml = await response.text();
    for (const path of ['/', '/partneri', '/en', '/en/partneri', '/ru', '/ru/partneri']) {
      const url = path === '/' ? 'https://klopino.example/' : `https://klopino.example${path}`;
      expect(xml).toContain(`<loc>${url}</loc>`);
    }
    expect(xml).toContain('hreflang="x-default"');
    expect((xml.match(/<url>/g) ?? []).length).toBe(6);
  });
});
