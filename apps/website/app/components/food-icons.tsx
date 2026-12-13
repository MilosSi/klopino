/**
 * Klopino's food icon set — 8 outline
 * 24x24 icons at `stroke-width: 1.4` used as scattered decoration, plus the
 * shopping-bag icon (`stroke-width: 1.7`) that is the story protagonist.
 *
 * The paths are the brand's artwork — do not redraw or approximate them.
 */
import type { ReactNode } from 'react';

export interface FoodIconProps {
  size?: number;
  className?: string;
  /**
   * Overrides the icon's default stroke width. Only `ShoppingBagIcon` reads
   * this -- the venues morph widget's instance uses 1.8 instead of the
   * story bag's default 1.7; the other 8 icons keep
   * their fixed 1.4 regardless.
   */
  strokeWidth?: number;
}

interface IconBaseProps extends FoodIconProps {
  strokeWidth: number;
  children: ReactNode;
}

function IconBase({ size = 24, className, strokeWidth, children }: IconBaseProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  );
}

export function CherriesIcon(props: FoodIconProps) {
  return (
    <IconBase {...props} strokeWidth={1.4}>
      <circle cx="8" cy="16" r="3.4" />
      <circle cx="16" cy="17" r="2.9" />
      <path d="M8 12.6c0-4 3-7 7-8M16 14.1c0-3 1-5 3-6" />
    </IconBase>
  );
}

export function PizzaIcon(props: FoodIconProps) {
  return (
    <IconBase {...props} strokeWidth={1.4}>
      <path d="M12 3l8 16a20 20 0 01-16 0z" />
      <circle cx="11" cy="11" r="1" />
      <circle cx="14" cy="15.5" r="1" />
      <circle cx="9" cy="16" r="1" />
    </IconBase>
  );
}

export function CoffeeIcon(props: FoodIconProps) {
  return (
    <IconBase {...props} strokeWidth={1.4}>
      <rect x="4" y="8" width="12" height="9" rx="2.5" />
      <path d="M16 10h2.5a2.5 2.5 0 010 5H16" />
      <path d="M6.5 4.5v2M10 3.8v2.7M13.5 4.5v2" />
    </IconBase>
  );
}

export function BowlIcon(props: FoodIconProps) {
  return (
    <IconBase {...props} strokeWidth={1.4}>
      <path d="M3.5 11h17a8.5 8.5 0 01-17 0z" />
      <path d="M8.5 8c0-2 1-3 2-4M13.5 8c0-2 1-3 2-4" />
    </IconBase>
  );
}

export function BreadIcon(props: FoodIconProps) {
  return (
    <IconBase {...props} strokeWidth={1.4}>
      <path d="M4 12a4 4 0 014-4h8a4 4 0 014 4v5a2 2 0 01-2 2H6a2 2 0 01-2-2z" />
      <path d="M8.5 8V6M12 8V6M15.5 8V6" />
    </IconBase>
  );
}

export function IceCreamIcon(props: FoodIconProps) {
  return (
    <IconBase {...props} strokeWidth={1.4}>
      <path d="M8 10.5h8l-4 10.5z" />
      <path d="M8 10.5a4 4 0 018 0" />
    </IconBase>
  );
}

export function BurgerIcon(props: FoodIconProps) {
  return (
    <IconBase {...props} strokeWidth={1.4}>
      <path d="M4.5 9.5a7.5 4.5 0 0115 0z" />
      <path d="M4.5 12.5h15" />
      <path d="M4.5 15.5h15a4 4 0 01-4 4h-7a4 4 0 01-4-4z" />
    </IconBase>
  );
}

export function CakeIcon(props: FoodIconProps) {
  return (
    <IconBase {...props} strokeWidth={1.4}>
      <path d="M4.5 20v-6a2 2 0 012-2h11a2 2 0 012 2v6z" />
      <path d="M4.5 16c2 1.5 4 1.5 6 0s4-1.5 6 0 1.5 1 3 0" />
      <path d="M12 12V9" />
      <circle cx="12" cy="7.2" r="1.1" />
    </IconBase>
  );
}

/** The story protagonist — stroke-width 1.7, not 1.4 like the other 8.
    Callers may override via `strokeWidth` (the venues morph widget's
    instance uses 1.8). */
export function ShoppingBagIcon({ strokeWidth = 1.7, ...props }: FoodIconProps) {
  return (
    <IconBase {...props} strokeWidth={strokeWidth}>
      <path d="M5.5 8h13l-1.2 11.2a2 2 0 01-2 1.8H8.7a2 2 0 01-2-1.8z" />
      <path d="M8.8 8V6a3.2 3.2 0 016.4 0v2" />
    </IconBase>
  );
}
