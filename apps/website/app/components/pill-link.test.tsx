/**
 * PillLink tests: each variant renders its distinguishing class, and a
 * caller-supplied className correctly overrides (not just appends to) a
 * conflicting variant class via tailwind-merge.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PillLink, type PillLinkVariant } from './pill-link';

function classTokens(el: Element): string[] {
  return el.className.split(/\s+/).filter(Boolean);
}

const VARIANT_MARKER: Record<PillLinkVariant, string> = {
  cream: 'bg-cream',
  'ghost-dark': 'text-cream',
  terracotta: 'bg-terracotta',
};

describe('PillLink', () => {
  for (const [variant, marker] of Object.entries(VARIANT_MARKER) as [PillLinkVariant, string][]) {
    it(`renders the "${variant}" variant as a link with its distinguishing class`, () => {
      render(
        <PillLink href="#test" variant={variant}>
          Test
        </PillLink>,
      );
      const link = screen.getByRole('link', { name: 'Test' });
      expect(classTokens(link)).toContain(marker);
    });
  }

  it('lets a caller className override the variant background instead of merely appending to it', () => {
    render(
      <PillLink href="#test" variant="cream" className="bg-white">
        Test
      </PillLink>,
    );
    const tokens = classTokens(screen.getByRole('link', { name: 'Test' }));
    expect(tokens).toContain('bg-white');
    expect(tokens).not.toContain('bg-cream');
  });
});
