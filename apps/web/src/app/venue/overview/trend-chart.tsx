import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { localeTag } from '../../../lib/format';

const VIEW_W = 680;
const VIEW_H = 196;
const PAD_TOP = 26;
const PAD_BOTTOM = 22;
const PLOT_H = VIEW_H - PAD_TOP - PAD_BOTTOM;
// Matches the old in-SVG <text y={VIEW_H - 4}> baseline, expressed as a
// percentage of the container height so it tracks the SVG's fixed aspect
// ratio regardless of rendered width.
const AXIS_LABEL_BOTTOM_PCT = (4 / VIEW_H) * 100;

/**
 * Sold-per-day bars (v4, generalized for Pregled + Performanse): rounded
 * marks, hover dims the rest and prints a caller-formatted tooltip above the
 * active bar (edge-clamped so it never clips at the chart's ends); recessive
 * baseline + one dashed gridline. Generic over the value field so both the
 * bags-sold series (Pregled) and the chain's sold-per-day series
 * (Performanse) share one implementation.
 *
 * The SVG carries geometry only (bars, gridline, baseline) — it scales
 * correctly with container width. Text (tooltip, axis date labels) is an
 * HTML overlay positioned with percentages, so it renders at its true font
 * size regardless of how wide the card is (see hero-revenue.tsx for the
 * same pattern). The SVG's viewBox aspect ratio is fixed and no explicit
 * height is set, so its rendered height always scales with its width —
 * percentage-based top/bottom positioning on the overlay stays aligned.
 */
export function TrendChart<T extends { date: string; value: number }>({
  trend,
  ariaLabel,
  emptyText,
  tooltip,
}: {
  trend: readonly T[];
  ariaLabel: string;
  emptyText: string;
  tooltip: (item: T) => string;
}) {
  const { i18n } = useTranslation('venue');
  const [hover, setHover] = useState<number | null>(null);

  const max = Math.max(...trend.map((day) => day.value), 0);
  if (trend.length === 0 || max === 0) {
    return <p className="mt-3 text-sm text-muted">{emptyText}</p>;
  }

  const step = VIEW_W / trend.length;
  const barWidth = Math.max(3, Math.min(step - 4, 44));
  const radius = Math.min(7, barWidth / 2);
  const baseline = PAD_TOP + PLOT_H;
  const yFor = (value: number) => PAD_TOP + PLOT_H * (1 - value / max);
  const shortDate = (iso: string) =>
    new Intl.DateTimeFormat(localeTag(i18n.language), { day: 'numeric', month: 'numeric' }).format(
      new Date(`${iso}T00:00:00`),
    );
  const first = trend[0];
  const last = trend[trend.length - 1];

  // A zero-value day has no bar, so there is nothing to point a tooltip at.
  const hoveredDay = hover !== null ? trend[hover] : undefined;
  const showTooltip = hover !== null && hoveredDay !== undefined && hoveredDay.value > 0;
  const tooltipLeftPct = hover !== null ? ((hover + 0.5) / trend.length) * 100 : 0;
  const tooltipTopPct = showTooltip && hoveredDay ? (yFor(hoveredDay.value) / VIEW_H) * 100 : 0;
  const tooltipXTransform =
    tooltipLeftPct < 8
      ? 'translateX(0%)'
      : tooltipLeftPct > 92
        ? 'translateX(-100%)'
        : 'translateX(-50%)';

  return (
    <div className="relative mt-3">
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        role="img"
        aria-label={ariaLabel}
        className="block w-full"
      >
        <line
          x1="0"
          x2={VIEW_W}
          y1={yFor(max)}
          y2={yFor(max)}
          className="stroke-border"
          strokeDasharray="3 4"
        />
        <line
          x1="0"
          x2={VIEW_W}
          y1={baseline}
          y2={baseline}
          className="stroke-border-strong"
          strokeWidth="1.5"
        />
        {trend.map((day, index) => {
          const x = index * step + (step - barWidth) / 2;
          const y = yFor(day.value);
          const active = hover === index;
          return (
            <g key={day.date}>
              <rect
                x={index * step}
                y={0}
                width={step}
                height={VIEW_H}
                fill="transparent"
                onMouseEnter={() => setHover(index)}
                onMouseLeave={() => setHover(null)}
              />
              {day.value > 0 ? (
                <path
                  d={`M ${x} ${baseline} V ${y + radius} Q ${x} ${y} ${x + radius} ${y} H ${x + barWidth - radius} Q ${x + barWidth} ${y} ${x + barWidth} ${y + radius} V ${baseline} Z`}
                  className="fill-primary"
                  opacity={hover === null ? 0.9 : active ? 1 : 0.34}
                  pointerEvents="none"
                />
              ) : null}
            </g>
          );
        })}
      </svg>

      {showTooltip && hoveredDay ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute whitespace-nowrap font-display text-[15px] font-bold text-ink tabular-nums"
          style={{
            left: `${tooltipLeftPct}%`,
            top: `${tooltipTopPct}%`,
            transform: `${tooltipXTransform} translateY(calc(-100% - 8px))`,
          }}
        >
          {tooltip(hoveredDay)}
        </div>
      ) : null}

      {first && last ? (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 whitespace-nowrap text-[11px] text-muted tabular-nums"
            style={{ bottom: `${AXIS_LABEL_BOTTOM_PCT}%` }}
          >
            {shortDate(first.date)}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 whitespace-nowrap text-[11px] text-muted tabular-nums"
            style={{ bottom: `${AXIS_LABEL_BOTTOM_PCT}%` }}
          >
            {shortDate(last.date)}
          </div>
        </>
      ) : null}
    </div>
  );
}
