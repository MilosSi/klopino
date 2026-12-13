import { Bell, CaretRight, Flag, TrendDown, TrendUp, Warning } from '@phosphor-icons/react';
import type { PerformanceAlertResponse } from '@so/contracts';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../../lib/cn';
import { localeTag } from '../../../lib/format';
import { Card } from '../../../ui/card';

type Tone = 'danger' | 'accent' | 'success';

/** Visible-row budget beside the ~700px table — a chain of 47 venues can produce 30–40 alerts. */
const COLLAPSED_LIMIT = 6;

function SignalRow({
  icon,
  tone,
  text,
  hint,
  actionLabel,
  onAction,
}: {
  icon: ReactNode;
  tone: Tone;
  text: string;
  hint: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onAction}
        className={cn(
          'flex w-full items-center gap-2.5 rounded-[13px] border px-3.5 py-3 text-left transition-colors',
          tone === 'danger' && 'border-danger/20 bg-danger-soft hover:border-danger/40',
          tone === 'accent' && 'border-accent/25 bg-accent-soft hover:border-accent/45',
          tone === 'success' && 'border-success/25 bg-success-soft hover:border-success/45',
        )}
      >
        <span className="sr-only">{actionLabel}: </span>
        <span
          className={cn(
            'shrink-0',
            tone === 'danger' && 'text-danger-ink',
            tone === 'accent' && 'text-accent-ink',
            tone === 'success' && 'text-success-ink',
          )}
        >
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14.5px] font-semibold leading-snug text-ink">{text}</span>
          <span className="block text-[12.5px] text-muted">{hint}</span>
        </span>
        <CaretRight size={14} aria-hidden="true" className="shrink-0 text-muted" />
      </button>
    </li>
  );
}

const TONE_BY_SEVERITY: Record<PerformanceAlertResponse['severity'], Tone> = {
  danger: 'danger',
  warning: 'accent',
  positive: 'success',
};

/**
 * „Traži pažnju" for Performanse — the same notification design as the Pregled
 * card, fed by the deterministic chain alert engine. Every row is a CTA that
 * opens the venue's detail dialog.
 */
export function PerformanceAlerts({
  alerts,
  onPick,
}: {
  alerts: PerformanceAlertResponse[] | undefined;
  onPick: (venueId: string) => void;
}) {
  const { t, i18n } = useTranslation('venue');
  const [expanded, setExpanded] = useState(false);
  const pct = (value: number) =>
    new Intl.NumberFormat(localeTag(i18n.language), {
      style: 'percent',
      maximumFractionDigits: 0,
    }).format(Math.abs(value));
  const pp = (value: number) => Math.round(Math.abs(value) * 100);

  const content = (alert: PerformanceAlertResponse): { text: string; hint: string } => {
    switch (alert.kind) {
      case 'SELL_THROUGH_BELOW_CHAIN':
        return {
          text: t('performance.alerts.belowChain', {
            name: alert.venueName,
            rate: pct(alert.current ?? 0),
            pp: pp(alert.value),
          }),
          hint: t('performance.alerts.belowChainHint'),
        };
      case 'SELL_THROUGH_DROP':
        return {
          text: t('performance.alerts.sellThroughDrop', {
            name: alert.venueName,
            previous: pct(alert.baseline ?? 0),
            rate: pct(alert.current ?? 0),
          }),
          hint: t('performance.alerts.sellThroughDropHint'),
        };
      case 'REVENUE_DROP':
        return {
          text: t('performance.alerts.revenueDrop', {
            name: alert.venueName,
            pct: pct(alert.value),
          }),
          hint: t('performance.alerts.revenueDropHint'),
        };
      case 'PUBLISHED_DROP':
        return {
          text: t('performance.alerts.publishedDrop', {
            name: alert.venueName,
            pct: pct(alert.value),
          }),
          hint: t('performance.alerts.publishedDropHint'),
        };
      case 'HIGH_NO_SHOW':
        return {
          text: t('performance.alerts.highNoShow', {
            name: alert.venueName,
            rate: pct(alert.value),
          }),
          hint: t('performance.alerts.highNoShowHint', { threshold: pct(alert.baseline ?? 0) }),
        };
      case 'TOP_PERFORMER':
        return {
          text: t('performance.alerts.topPerformer', {
            name: alert.venueName,
            rate: pct(alert.current ?? 0),
          }),
          hint: t('performance.alerts.topPerformerHint'),
        };
      default: {
        const exhaustive: never = alert.kind;
        throw new Error(String(exhaustive));
      }
    }
  };

  const icon = (alert: PerformanceAlertResponse): ReactNode => {
    switch (alert.kind) {
      case 'SELL_THROUGH_BELOW_CHAIN':
      case 'SELL_THROUGH_DROP':
        return <TrendDown size={17} aria-hidden="true" />;
      case 'REVENUE_DROP':
      case 'PUBLISHED_DROP':
        return <Warning size={17} aria-hidden="true" />;
      case 'HIGH_NO_SHOW':
        return <Flag size={17} aria-hidden="true" />;
      case 'TOP_PERFORMER':
        return <TrendUp size={17} aria-hidden="true" />;
      default: {
        const exhaustive: never = alert.kind;
        throw new Error(String(exhaustive));
      }
    }
  };

  const problems = alerts?.filter((alert) => alert.severity !== 'positive') ?? [];
  const positives = alerts?.filter((alert) => alert.severity === 'positive') ?? [];
  const problemCount = problems.length;
  const hiddenCount = problemCount - COLLAPSED_LIMIT;
  // Positives (e.g. "best venue in the chain") always sort last; slicing the raw
  // alerts array when collapsed would silently drop that signal off the bottom
  // whenever six-plus problems exist, so it's re-appended in full instead.
  const visible = expanded ? (alerts ?? []) : [...problems.slice(0, COLLAPSED_LIMIT), ...positives];

  return (
    <Card className="zc rounded-[18px] border-border-strong p-5">
      <h2 className="flex items-center gap-2 font-display text-[17px] font-semibold text-ink">
        <Bell size={17} aria-hidden="true" className="text-danger-ink" />
        {t('performance.attentionTitle')}
        {problemCount > 0 ? (
          <span className="ml-auto inline-flex min-w-6 items-center justify-center rounded-full bg-danger px-1.5 py-0.5 text-xs font-bold text-white">
            {problemCount}
          </span>
        ) : null}
      </h2>
      {alerts === undefined ? (
        <div className="mt-3 h-24 animate-pulse rounded-lg bg-surface-2 motion-reduce:animate-none" />
      ) : alerts.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{t('performance.attentionEmpty')}</p>
      ) : (
        <>
          <ul className="mt-3 space-y-2">
            {visible.map((alert) => {
              const { text, hint } = content(alert);
              return (
                <SignalRow
                  key={`${alert.kind}-${alert.venueId}`}
                  tone={TONE_BY_SEVERITY[alert.severity]}
                  icon={icon(alert)}
                  text={text}
                  hint={hint}
                  actionLabel={t('performance.viewVenue')}
                  onAction={() => onPick(alert.venueId)}
                />
              );
            })}
          </ul>
          {hiddenCount > 0 ? (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((current) => !current)}
              className="mt-3 text-[13px] font-semibold text-primary-text"
            >
              {expanded
                ? t('performance.showLess')
                : t('performance.showMore', { count: hiddenCount })}
            </button>
          ) : null}
        </>
      )}
    </Card>
  );
}
