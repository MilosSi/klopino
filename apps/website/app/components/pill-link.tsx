/**
 * The recurring pill-button-as-anchor pattern (used by every CTA): a rounded-full `<a>` in one of
 * three brand palettes. Height/padding/font-size are left to the caller via
 * `className` because they differ per placement (nav CTA: 40px; hero/final
 * CTA: 54-56px) — this component only owns the shape and the color +
 * hover behavior.
 *
 * Caller `className` is merged with `twMerge`, not string concatenation —
 * so an override like `bg-white` correctly replaces the variant's own
 * `bg-*` class instead of losing a Tailwind specificity fight to whichever
 * comes later in the compiled stylesheet. No `clsx` needed here: there's no
 * conditional class logic, just a fixed list of strings (mirrors apps/web's
 * `cn` helper, minus the part that isn't needed).
 */
import type { ComponentPropsWithoutRef } from 'react';
import { twMerge } from 'tailwind-merge';

export type PillLinkVariant = 'cream' | 'ghost-dark' | 'terracotta';

const VARIANT_CLASSES: Record<PillLinkVariant, string> = {
  // Cream bg, terracotta-dark text (nav CTA, hero primary, final CTA primary).
  cream: 'bg-cream text-terracotta-dark font-bold hover:bg-white',
  // Transparent with a translucent cream border, for use on terracotta bg
  // (hero secondary, final CTA secondary).
  'ghost-dark': 'border border-[rgba(253,239,230,0.5)] text-cream font-semibold hover:border-cream',
  // Solid terracotta bg, white text (e.g. "Prijavi svoj lokal").
  terracotta: 'bg-terracotta text-white font-bold hover:bg-terracotta-dark',
};

export interface PillLinkProps extends ComponentPropsWithoutRef<'a'> {
  variant: PillLinkVariant;
}

export function PillLink({ variant, className, children, ...rest }: PillLinkProps) {
  const classes = twMerge(
    'inline-flex items-center justify-center rounded-full',
    VARIANT_CLASSES[variant],
    className,
  );

  return (
    <a {...rest} className={classes}>
      {children}
    </a>
  );
}
