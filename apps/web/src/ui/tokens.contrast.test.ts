/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Parse the design tokens straight from index.css so this gate guards the REAL
// values (no duplication, no drift). WCAG AA contrast is pure math, so unlike
// axe-in-jsdom it actually verifies colors. This is the spec's contrast gate.

// vitest runs with cwd = apps/web (the package root).
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

function section(marker: string): Record<string, string> {
  const start = css.indexOf(marker);
  if (start === -1) throw new Error(`block ${marker} not found`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('\n}', open);
  const body = css.slice(open, close);
  const map: Record<string, string> = {};
  for (const m of body.matchAll(/--(color-[a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)) {
    map[m[1]] = m[2];
  }
  return map;
}

const light = section('@theme {');
const dark = { ...light, ...section('.dark {') };

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

function contrast(fg: string, bg: string): number {
  const a = luminance(fg);
  const b = luminance(bg);
  const [hi, lo] = a >= b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

// fg, bg, minRatio. 4.5 = AA normal text; 3.0 = AA large/bold text only.
const PAIRS: ReadonlyArray<[string, string, number]> = [
  ['color-ink', 'color-bg', 4.5],
  ['color-ink', 'color-surface', 4.5],
  ['color-ink', 'color-surface-2', 4.5],
  ['color-muted', 'color-bg', 4.5],
  ['color-muted', 'color-surface', 4.5],
  ['color-primary-text', 'color-bg', 4.5], // small terracotta text
  ['color-primary-text', 'color-surface', 4.5],
  ['color-primary', 'color-surface', 3.0], // bright brand — LARGE text only
  ['color-on-primary', 'color-primary-strong', 4.5], // primary button
  ['color-success-ink', 'color-success-soft', 4.5],
  ['color-warning-ink', 'color-warning-soft', 4.5],
  ['color-danger-ink', 'color-danger-soft', 4.5],
  ['color-info-ink', 'color-info-soft', 4.5],
  ['color-accent-ink', 'color-accent-soft', 4.5],
];

describe.each([
  ['light', light],
  ['dark', dark],
])('token contrast — %s', (_name, map) => {
  it.each(PAIRS)('%s on %s ≥ %f:1', (fg, bg, min) => {
    const ratio = contrast(map[fg], map[bg]);
    expect(
      ratio,
      `${fg} (${map[fg]}) on ${bg} (${map[bg]}) = ${ratio.toFixed(2)}:1`,
    ).toBeGreaterThanOrEqual(min);
  });
});
