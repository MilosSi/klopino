import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { localeTag } from '../../../lib/format';

const VIEW_W = 680;
const VIEW_H = 196;
const PAD_TOP = 26;
const PAD_BOTTOM = 22;
const PLOT_H = VIEW_H - PAD_TOP - PAD_BOTTOM;

/** 2024-01-01 is a Monday — anchor for locale weekday initials, Monday-first. */
function weekdayLabel(index: number, language: string): string {
  return new Intl.DateTimeFormat(localeTag(language), { weekday: 'short' }).format(
    new Date(Date.UTC(2024, 0, 1 + index)),
  );
}

/**
 * Average sold per weekday (v3): rounded bars, hover dims the rest, prints the
 * value above the active bar and bolds its day label.
 */
export function WeekdayChart({ averages }: { averages: readonly number[] }) {
  const { t, i18n } = useTranslation('venue');
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...averages, 0);
  if (averages.length === 0 || max === 0) {
    return <p className="mt-3 text-sm text-muted">{t('overview.noData')}</p>;
  }

  const step = VIEW_W / averages.length;
  const barWidth = Math.min(step - 12, 44);
  const radius = Math.min(7, barWidth / 2);
  const baseline = PAD_TOP + PLOT_H;
  const fmt = new Intl.NumberFormat(localeTag(i18n.language), { maximumFractionDigits: 1 });

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      role="img"
      aria-label={t('overview.weekdayTitle')}
      className="mt-3 block w-full"
    >
      <line
        x1="0"
        x2={VIEW_W}
        y1={PAD_TOP + PLOT_H * 0}
        y2={PAD_TOP + PLOT_H * 0}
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
      {averages.map((value, index) => {
        const height = (value / max) * PLOT_H;
        const x = index * step + (step - barWidth) / 2;
        const y = baseline - height;
        const center = index * step + step / 2;
        const active = hover === index;
        return (
          <g key={index}>
            <rect
              x={index * step}
              y={0}
              width={step}
              height={VIEW_H}
              fill="transparent"
              onMouseEnter={() => setHover(index)}
              onMouseLeave={() => setHover(null)}
            />
            {value > 0 ? (
              <path
                d={`M ${x} ${baseline} V ${y + radius} Q ${x} ${y} ${x + radius} ${y} H ${x + barWidth - radius} Q ${x + barWidth} ${y} ${x + barWidth} ${y + radius} V ${baseline} Z`}
                className="fill-primary"
                opacity={hover === null ? 0.9 : active ? 1 : 0.34}
                pointerEvents="none"
              />
            ) : null}
            {active ? (
              <text
                x={center}
                y={y - 7}
                textAnchor="middle"
                className="fill-current font-display text-[15px] font-bold text-ink tabular-nums"
              >
                {fmt.format(value)} {t('overview.bagsUnit')}
              </text>
            ) : null}
            <text
              x={center}
              y={VIEW_H - 4}
              textAnchor="middle"
              className={
                active ? 'fill-current text-[11px] font-bold text-ink' : 'fill-muted text-[11px]'
              }
            >
              {weekdayLabel(index, i18n.language)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
