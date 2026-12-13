/**
 * The cream marquee band under the hero. Two identical
 * runs side by side inside a `width: max-content` row, animated with the
 * `mq` keyframe (app.css) from translateX(0) to translateX(-50%) — the
 * second run is `aria-hidden` and only exists to make the loop seamless.
 */
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { SHOW_TICKER, TICKER_SPEED_S } from '../../config/home-content';

export interface TickerProps {
  /** Show/hide the whole band. */
  show?: boolean;
  /** Marquee duration in seconds, 20-120. */
  tickerSpeed?: number;
}

const ITEM_KEYS = ['1', '2', '3', '4', '5'] as const;

export function Ticker({ show = SHOW_TICKER, tickerSpeed = TICKER_SPEED_S }: TickerProps) {
  const { t } = useTranslation('website');
  if (!show) return null;

  const items = ITEM_KEYS.map((key) => t(`homepage.ticker.items.${key}`));

  // A plain helper (not a component) so both runs render as the same JSX
  // shape rather than two distinct component types across re-renders.
  const renderRun = (hidden: boolean) => (
    <span
      aria-hidden={hidden ? 'true' : undefined}
      className="flex gap-[30px] whitespace-nowrap pr-[30px]"
    >
      {items.map((item, index) => (
        <Fragment key={index}>
          <span>{item}</span>
          <span className="text-terracotta">✳</span>
        </Fragment>
      ))}
    </span>
  );

  return (
    <div className="overflow-hidden border-b border-border-1 bg-cream">
      <div
        className="flex w-max items-center py-[14px] font-mono text-xs uppercase tracking-[0.1em] text-muted-2"
        style={{ animation: `mq ${tickerSpeed}s linear infinite` }}
      >
        {renderRun(false)}
        {renderRun(true)}
      </div>
    </div>
  );
}
