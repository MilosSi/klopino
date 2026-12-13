/**
 * "Za restorane" — the morphing "surplus -> offer ->
 * customer" widget (motion instead of three paragraphs) and a static
 * merchant-panel mockup on the right. The widget reuses the shared
 * `useAutoAdvance` hook (also used by the story stage), wrapping through 3
 * states on a 2200ms loop with no hover-pause (only the story stage pauses).
 */
import { useTranslation } from 'react-i18next';
import { Reveal } from '../use-reveal';
import { ShoppingBagIcon } from '../food-icons';
import { PillLink } from '../pill-link';
import {
  EXAMPLE_CODE,
  EXAMPLE_CODE_2,
  EXAMPLE_COLLECTED_TIME,
  EXAMPLE_CUSTOMER,
  EXAMPLE_CUSTOMER_2,
  EXAMPLE_PICKUP_START,
  EXAMPLE_PICKUP_WINDOW,
  EXAMPLE_PRICE,
  EXAMPLE_PUBLISHED_COUNT,
  EXAMPLE_PUBLISH_TIME,
  EXAMPLE_RESERVED_COUNT,
  EXAMPLE_TOTAL_AMOUNT,
  EXAMPLE_VENUE_NAME,
  MORPH_INTERVAL_MS,
} from '../../config/home-content';
import { useAutoAdvance } from '../use-auto-advance';
import klopinoMark from '../../images/klopino-znak-transparent.png';

const MORPH_STATE_COUNT = 3;

/** Interpolation values for morph states 2 and 3 -- unused keys in a given
    state's template are simply ignored by i18next. */
const MORPH_INTERPOLATION = {
  time: EXAMPLE_PUBLISH_TIME,
  price: EXAMPLE_PRICE,
  pickupTime: EXAMPLE_PICKUP_START,
  name: EXAMPLE_CUSTOMER,
  code: EXAMPLE_CODE,
};

export function VenuesSection() {
  const { t } = useTranslation('website');
  const { active } = useAutoAdvance(MORPH_STATE_COUNT, MORPH_INTERVAL_MS);
  const stateKey = String(active + 1);

  return (
    <section id="restorani" className="bg-cream">
      <div
        className="mx-auto grid items-center"
        style={{
          // `min(100%, 320px)` guards against the same grid-blowout hazard
          // as hero.tsx -- a bare px minimum never shrinks below itself.
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,320px), 1fr))',
          gap: 'clamp(36px,5vw,72px)',
          padding: 'clamp(56px,7vw,104px) clamp(24px,5vw,64px)',
          maxWidth: 1240,
        }}
      >
        <div>
          <Reveal
            as="div"
            index={0}
            className="font-mono text-xs uppercase tracking-[0.14em] text-muted-2"
          >
            {t('homepage.venues.eyebrow')}
          </Reveal>
          <Reveal
            as="h2"
            index={1}
            className="mt-3.5 font-display font-semibold"
            style={{
              fontSize: 'clamp(30px,4vw,52px)',
              lineHeight: 1.04,
              letterSpacing: '-0.025em',
            }}
          >
            {t('homepage.venues.title')}
          </Reveal>
          <Reveal
            as="p"
            index={2}
            className="mt-[18px] max-w-[440px] text-[16.5px] leading-[1.6] text-body-text"
          >
            {t('homepage.venues.paragraph')}
          </Reveal>

          <Reveal
            as="div"
            index={3}
            className="mt-7 rounded-[18px] border border-border-1 bg-white px-[22px] py-5"
            style={{ maxWidth: 470 }}
          >
            <div className="font-mono text-[10.5px] uppercase tracking-[0.11em] text-muted-2">
              {t('homepage.venues.morph.header')}
            </div>
            <div className="mt-4 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div
                  data-testid="venues-morph-label"
                  className="font-display font-bold text-ink"
                  style={{ fontSize: 'clamp(19px,2vw,24px)' }}
                >
                  {t(`homepage.venues.morph.states.${stateKey}.label`)}
                </div>
                <div data-testid="venues-morph-note" className="mt-1 text-sm text-muted">
                  {t(`homepage.venues.morph.states.${stateKey}.note`, MORPH_INTERPOLATION)}
                </div>
              </div>
              <div className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-full bg-sand text-sand-text">
                {/* This instance is stroke 1.8, not
                    the story bag's default 1.7. */}
                <ShoppingBagIcon size={24} strokeWidth={1.8} />
              </div>
            </div>
            <div className="mt-[18px] flex gap-1.5">
              {Array.from({ length: MORPH_STATE_COUNT }, (_, index) => (
                <span
                  key={index}
                  data-testid={`venues-progress-${index}`}
                  data-active={index === active}
                  className="h-1 flex-1 rounded-full transition-[background] duration-[.4s]"
                  style={{
                    background:
                      index === active ? 'var(--color-terracotta)' : 'var(--color-border-1)',
                  }}
                />
              ))}
            </div>
          </Reveal>

          <Reveal as="div" index={4} className="mt-[26px]">
            <PillLink
              href="/partneri"
              variant="terracotta"
              className="h-[52px] px-[26px] text-base"
            >
              {t('homepage.venues.cta')}
            </PillLink>
          </Reveal>
        </div>

        <Reveal
          as="div"
          index={2}
          className="min-w-0 overflow-hidden rounded-[20px] border border-border-1 bg-white shadow-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-2 px-5 py-[15px]">
            <div className="flex items-center gap-[9px]">
              <img
                src={klopinoMark}
                width={20}
                height={20}
                alt=""
                loading="lazy"
                decoding="async"
                className="block"
              />
              <span className="font-display text-[15px] font-bold">
                {t('homepage.venues.panel.title')}
              </span>
              <span className="text-[12.5px] text-muted">· {EXAMPLE_VENUE_NAME}</span>
            </div>
          </div>

          <div className="bg-cream p-5">
            <div
              className="grid gap-2.5"
              style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))' }}
            >
              <div className="rounded-xl border border-border-2 bg-white px-[15px] py-[13px]">
                <div className="text-xs text-muted">
                  {t('homepage.venues.panel.stats.published.label')}
                </div>
                <div className="mt-0.5 font-display text-[22px] font-bold">
                  {EXAMPLE_PUBLISHED_COUNT}{' '}
                  <span className="text-xs font-medium text-muted">
                    {t('homepage.venues.panel.stats.published.unit')}
                  </span>
                </div>
              </div>
              <div className="rounded-xl border border-border-2 bg-white px-[15px] py-[13px]">
                <div className="text-xs text-muted">
                  {t('homepage.venues.panel.stats.reserved.label')}
                </div>
                <div className="mt-0.5 font-display text-[22px] font-bold">
                  {EXAMPLE_RESERVED_COUNT}
                </div>
              </div>
              <div className="rounded-xl border border-sand-border bg-sand px-[15px] py-[13px]">
                <div className="text-xs text-sand-text">
                  {t('homepage.venues.panel.stats.revenue.label')}
                </div>
                <div className="mt-0.5 font-display text-[22px] font-bold text-sand-text">
                  {EXAMPLE_TOTAL_AMOUNT} <span className="text-xs font-medium">RSD</span>
                </div>
              </div>
            </div>

            <div className="mb-2.5 mt-5 font-mono text-[10.5px] uppercase tracking-[0.09em] text-muted-2">
              {t('homepage.venues.panel.reservationsLabel', { window: EXAMPLE_PICKUP_WINDOW })}
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border-2 bg-white px-[15px] py-3">
                <div className="flex items-center gap-[11px]">
                  <span className="font-mono text-[13.5px] font-bold">{EXAMPLE_CODE}</span>
                  <span className="text-[13.5px] text-muted">{EXAMPLE_CUSTOMER}</span>
                </div>
                <span className="rounded-full bg-success-bg px-2.5 py-1 text-[11.5px] font-semibold text-success-text">
                  {t('homepage.venues.panel.statusCollected', { time: EXAMPLE_COLLECTED_TIME })}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border-2 bg-white px-[15px] py-3">
                <div className="flex items-center gap-[11px]">
                  <span className="font-mono text-[13.5px] font-bold">{EXAMPLE_CODE_2}</span>
                  <span className="text-[13.5px] text-muted">{EXAMPLE_CUSTOMER_2}</span>
                </div>
                <span className="rounded-full bg-warn-bg px-2.5 py-1 text-[11.5px] font-semibold text-sand-text">
                  {t('homepage.venues.panel.statusWaiting')}
                </span>
              </div>
              <div
                className="flex items-center justify-between gap-2.5 rounded-xl border border-dashed border-border-4 px-[15px] py-3"
                style={{ background: '#FCF8F1' }}
              >
                <span className="text-[13.5px] text-muted-2">
                  {t('homepage.venues.panel.emptySlot')}
                </span>
                {/* No merchant-panel page exists yet -- styled text, not a link. */}
                <span className="text-[13px] font-semibold text-terracotta">
                  {t('homepage.venues.panel.editOffer')}
                </span>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
