/**
 * Food artwork drawn from Klopino's own icon set on brand-token surfaces. It
 * stands in wherever the design called for a food photograph: one large icon
 * names the dish, a faint scatter of smaller icons gives the surface texture,
 * the same way the hero scatters the icons over the page.
 */
import type { ComponentType } from 'react';
import {
  BowlIcon,
  BreadIcon,
  CakeIcon,
  CherriesIcon,
  CoffeeIcon,
  type FoodIconProps,
} from './food-icons';

export type FoodArtTone = 'terracotta' | 'amber' | 'peach' | 'sand' | 'ink';

const TONES: Record<FoodArtTone, string> = {
  terracotta: 'bg-terracotta text-cream',
  amber: 'bg-amber text-ink',
  peach: 'bg-peach text-terracotta-dark',
  sand: 'bg-sand text-sand-text',
  ink: 'bg-ink-panel text-amber',
};

// Fixed positions so server-rendered and hydrated markup always match.
const SCATTER: readonly {
  Icon: ComponentType<FoodIconProps>;
  left: string;
  top: string;
  rotate: number;
}[] = [
  { Icon: CherriesIcon, left: '8%', top: '10%', rotate: -12 },
  { Icon: CoffeeIcon, left: '74%', top: '8%', rotate: 9 },
  { Icon: CakeIcon, left: '80%', top: '68%', rotate: -6 },
  { Icon: BowlIcon, left: '10%', top: '72%', rotate: 14 },
  { Icon: BreadIcon, left: '46%', top: '84%', rotate: -4 },
];

interface FoodArtProps {
  icon: ComponentType<FoodIconProps>;
  tone: FoodArtTone;
  /** Accessible name; without one the artwork is treated as decoration. */
  label?: string;
  /** The scatter is noise below ~80px, so small uses turn it off. */
  scatter?: boolean;
  className?: string;
}

export function FoodArt({ icon: Icon, tone, label, scatter = true, className }: FoodArtProps) {
  return (
    <div
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-tone={tone}
      className={`relative flex h-full w-full items-center justify-center overflow-hidden ${TONES[tone]} ${className ?? ''}`}
    >
      {scatter && (
        <div data-part="scatter" className="absolute inset-0 opacity-[0.2]">
          {SCATTER.map(({ Icon: SmallIcon, left, top, rotate }) => (
            <div
              key={`${left}-${top}`}
              className="absolute h-[16%] w-[16%] min-h-3 min-w-3"
              style={{ left, top, transform: `rotate(${rotate}deg)` }}
            >
              <SmallIcon className="h-full w-full" />
            </div>
          ))}
        </div>
      )}
      <div data-part="main" className="relative h-[52%] w-[52%]">
        <Icon className="h-full w-full" />
      </div>
    </div>
  );
}
