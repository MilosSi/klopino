import { Coins } from '@phosphor-icons/react';
import type { OverviewResponse } from '@so/contracts';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CURRENCY_UNIT, formatPrice, localeTag } from '../../../lib/format';
import { DeltaCaption } from './delta-caption';

const VIEW_W = 680;
const VIEW_H = 214;
const PAD_X = 10;
const PAD_TOP = 14;
const PAD_BOTTOM = 26;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Catmull-Rom → cubic Bézier (smooth curve). */
function smoothPath(points: readonly Point[]): string {
  const first = points[0];
  if (!first) return '';
  if (points.length < 3) {
    return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  }
  let d = `M ${first.x} ${first.y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    if (!p0 || !p1 || !p2 || !p3) continue;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

/**
 * The v3 hero: retained revenue over the range on a soft warm-gradient card,
 * with an interactive area chart — dots on every day, dashed guides, and a
 * dark tooltip naming the exact day and amount.
 */
export function HeroRevenue({
  data,
  language,
  rangeLabel,
}: {
  data: OverviewResponse | undefined;
  language: string;
  rangeLabel: string;
}) {
  const { t } = useTranslation('venue');
  const gradientId = useId();
  const [hover, setHover] = useState<number | null>(null);

  const trend = data?.trend ?? [];
  const series = trend.map((day) => day.revenue);
  const hasSeries = series.length > 1 && series.some((value) => value > 0);
  const max = Math.max(...series, 1) * 1.22;
  const step = series.length > 1 ? (VIEW_W - PAD_X * 2) / (series.length - 1) : 0;
  const points: Point[] = series.map((value, index) => ({
    x: PAD_X + index * step,
    y: PAD_TOP + (VIEW_H - PAD_TOP - PAD_BOTTOM) * (1 - value / max),
  }));
  const line = smoothPath(points);
  const first = points[0];
  const last = points[points.length - 1];
  const area =
    first && last
      ? `${line} L ${last.x} ${VIEW_H - PAD_BOTTOM} L ${first.x} ${VIEW_H - PAD_BOTTOM} Z`
      : '';

  const dayLabel = (iso: string) =>
    new Intl.DateTimeFormat(localeTag(language), { day: 'numeric', month: 'numeric' }).format(
      new Date(`${iso}T00:00:00`),
    );
  const showAllLabels = trend.length <= 10;
  const hovered = hover === null ? null : (trend[hover] ?? null);
  const hoveredPoint = hover === null ? null : (points[hover] ?? null);
  const gridYs = [0.5, 1].map((share) => PAD_TOP + (VIEW_H - PAD_TOP - PAD_BOTTOM) * (1 - share));

  return (
    <div
      className="zc-hero relative flex h-full flex-col overflow-hidden rounded-[22px] border border-border-strong p-7 pb-5"
      style={{
        background:
          'linear-gradient(158deg, var(--color-surface) 0%, var(--color-accent-soft-bg) 160%)',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="font-mono text-[11px] uppercase tracking-[0.09em] text-muted">
          {t('overview.heroTitle')} · {rangeLabel}
        </p>
        <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[13px] bg-primary/10">
          <Coins size={22} className="text-primary-text" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-2 flex items-baseline gap-2">
        <span className="font-display text-[58px] font-bold leading-[0.9] tracking-tight text-ink tabular-nums">
          {data
            ? new Intl.NumberFormat(localeTag(language), { maximumFractionDigits: 0 }).format(
                data.revenue,
              )
            : '—'}
        </span>
        <span className="text-[22px] font-semibold text-muted">{CURRENCY_UNIT}</span>
      </p>
      <div className="mt-3">
        {data ? (
          <DeltaCaption
            delta={data.deltas.revenue}
            previousValue={formatPrice(data.previous.revenue, language)}
            window={data.window}
            goodWhenUp
            language={language}
          />
        ) : null}
      </div>

      {hasSeries ? (
        <div className="relative mt-auto pt-4">
          <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} aria-hidden="true" className="block w-full">
            <defs>
              {/* The one deliberate gradient: the area fading out. */}
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            {gridYs.map((y) => (
              <line
                key={y}
                x1={PAD_X}
                x2={VIEW_W - PAD_X}
                y1={y}
                y2={y}
                className="stroke-border"
                strokeDasharray="3 4"
              />
            ))}
            <path d={area} fill={`url(#${gradientId})`} />
            <path
              d={line}
              fill="none"
              className="stroke-primary"
              strokeWidth="3"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {hoveredPoint ? (
              <line
                x1={hoveredPoint.x}
                x2={hoveredPoint.x}
                y1={PAD_TOP}
                y2={VIEW_H - PAD_BOTTOM}
                className="stroke-border-strong"
                strokeDasharray="3 4"
              />
            ) : null}
            {points.map((point, index) => (
              <g key={index}>
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={hover === index ? 6 : trend.length > 14 ? 2.5 : 3.5}
                  className={hover === index ? 'fill-surface stroke-primary' : 'fill-primary'}
                  strokeWidth={hover === index ? 3 : 0}
                />
                {(showAllLabels || index === 0 || index === points.length - 1) && trend[index] ? (
                  <text
                    x={point.x}
                    y={VIEW_H - 8}
                    textAnchor={
                      index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'
                    }
                    className="fill-muted text-[11.5px] tabular-nums"
                  >
                    {dayLabel(trend[index]?.date ?? '')}
                  </text>
                ) : null}
                {/* Invisible hit zone, larger than the mark. */}
                <rect
                  x={point.x - Math.max(step / 2, 12)}
                  y={0}
                  width={Math.max(step, 24)}
                  height={VIEW_H}
                  fill="transparent"
                  onMouseEnter={() => setHover(index)}
                  onMouseLeave={() => setHover(null)}
                />
              </g>
            ))}
          </svg>

          {hovered && hoveredPoint ? (
            <div
              className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-[9px] bg-ink px-2.5 py-1.5 text-center shadow-md"
              style={{
                left: `${Math.min(92, Math.max(8, (hoveredPoint.x / VIEW_W) * 100))}%`,
                top: `${(hoveredPoint.y / VIEW_H) * 100}%`,
              }}
              role="status"
            >
              <span className="block text-sm font-bold text-bg tabular-nums">
                {formatPrice(hovered.revenue, language)}
              </span>
              <span className="block text-[11px] text-muted">{dayLabel(hovered.date)}</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
