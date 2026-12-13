/**
 * The Klopino wave motif — a signature
 * brand shape reused as a section transition (hero -> cream, and cream ->
 * CTA flipped) and, in miniature, inside the app mockup header.
 *
 * This component renders the raw SVG only. Positioning it at a section edge
 * (`absolute`, `bottom: -1px`/`top: -1px`, sizing) is the caller's job via
 * `className` — the exact CSS varies per placement and isn't this
 * component's concern. `flip` is the one rendering detail (scaleY(-1)) the
 * component owns itself, since it's a property of the wave, not its layout.
 */

export type WaveVariant = 'section' | 'mini' | 'cta';

const VARIANTS: Record<WaveVariant, { viewBox: string; path: string }> = {
  section: {
    viewBox: '0 0 390 72',
    path: 'M0,44 C70,14 132,64 200,42 C262,22 322,58 390,30 L390,72 L0,72 Z',
  },
  mini: {
    viewBox: '0 0 390 40',
    path: 'M0,24 C70,4 132,34 200,22 C262,12 322,30 390,16 L390,40 L0,40 Z',
  },
  cta: {
    viewBox: '0 0 390 60',
    path: 'M0,36 C70,10 132,52 200,34 C262,18 322,48 390,24 L390,60 L0,60 Z',
  },
};

export interface WaveProps {
  variant: WaveVariant;
  /**
   * Flips the wave vertically (scaleY(-1)) — used entering the final CTA.
   * Applied as an inline `style.transform`: callers must not pass a
   * `transform`/`-scale-y-*` utility in `className`, or it will be
   * overwritten by (or fight with) this inline style.
   */
  flip?: boolean;
  className?: string;
  /** SVG fill; defaults to the cream background it usually transitions into. */
  fill?: string;
}

export function Wave({ variant, flip = false, className, fill = 'var(--color-cream)' }: WaveProps) {
  const { viewBox, path } = VARIANTS[variant];
  return (
    <svg
      viewBox={viewBox}
      preserveAspectRatio="none"
      aria-hidden="true"
      className={className}
      style={flip ? { transform: 'scaleY(-1)' } : undefined}
    >
      <path d={path} fill={fill} />
    </svg>
  );
}
