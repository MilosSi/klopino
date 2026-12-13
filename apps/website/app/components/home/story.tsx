/**
 * "Kako radi" — the signature interactive story. A
 * bag physically travels a curved SVG path across 6 stations; do not reduce
 * this to a vertical timeline.
 *
 * Station positions/time/label-side come from `STORY_STATIONS` (1-based
 * pairing with i18n `homepage.story.steps.N.*` -- see that config module's
 * comments). Autoplay/pause/click-to-jump is the shared `useAutoAdvance`
 * hook (also used by the "Za restorane" morph widget).
 */
import { useTranslation } from 'react-i18next';
import { Reveal } from '../use-reveal';
import { ShoppingBagIcon } from '../food-icons';
import {
  EXAMPLE_CODE,
  EXAMPLE_DISTANCE,
  EXAMPLE_ITEM_COUNT,
  EXAMPLE_PRICE,
  STORY_AUTOPLAY_MS,
  STORY_PATH,
  STORY_STATIONS,
} from '../../config/home-content';
import { useAutoAdvance } from '../use-auto-advance';

const STATION_COUNT = STORY_STATIONS.length;
/** i18n `steps` keys are 1-based; step 4 (index 3) has no `chipValue` key. */
const STEP_4_INDEX = 3;
/** Shared interpolation values for the step text/chipValue templates --
    each step's copy only references a subset (count/distance/price);
    unused keys in an i18next interpolation object are simply ignored. */
const STEP_INTERPOLATION = {
  count: EXAMPLE_ITEM_COUNT,
  distance: EXAMPLE_DISTANCE,
  price: EXAMPLE_PRICE,
};

export function Story() {
  const { t } = useTranslation('website');
  const { active, jumpTo, pause, resume } = useAutoAdvance(STATION_COUNT, STORY_AUTOPLAY_MS);

  const station = STORY_STATIONS[active];
  const stepKey = String(active + 1);
  // The bag sits on the opposite side of the dot from its label so it never
  // covers the text -- derived from the station's own `labelSide`, not from
  // the station's index parity (STORY_STATIONS happens to alternate today,
  // but that's not a rule this component should depend on).
  const bagAboveDot = station.labelSide === 'below';

  return (
    <section id="kako" className="border-b border-border-1 bg-cream-warm">
      <div
        className="mx-auto max-w-[1240px]"
        style={{ padding: 'clamp(56px,7vw,104px) clamp(24px,5vw,64px)' }}
      >
        <Reveal as="div" index={0} className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <div className="font-mono text-xs uppercase tracking-[0.14em] text-muted-2">
              {t('homepage.story.eyebrow')}
            </div>
            <h2
              className="mt-3.5 font-display font-semibold"
              style={{
                fontSize: 'clamp(30px,4vw,54px)',
                lineHeight: 1.04,
                letterSpacing: '-0.025em',
              }}
            >
              {t('homepage.story.title')}
            </h2>
          </div>
          <p className="max-w-[340px] text-[15.5px] leading-[1.55] text-body-text">
            {t('homepage.story.note')}
          </p>
        </Reveal>

        {/* This wrapper is the dedicated horizontal-scroll container that
            CONTAINS the 960px-min-width stage below (`overflow-x-auto` +
            `.no-scrollbar`, app.css) -- the stage itself scrolls within this
            box, it never stretches the section or the page. Confirmed via
            client visual-QA sweep (sređivanje wave 2): the actual mobile
            overflow bug was this section's horizontal padding drifting from
            the shared `clamp(24px,5vw,64px)` value used by every other
            section (fixed above), not this container. */}
        <div
          data-story-stage
          onMouseEnter={pause}
          onMouseLeave={resume}
          onFocus={pause}
          onBlur={(event) => {
            // Only resume once focus actually leaves the stage -- a station
            // <button> receiving focus also fires `blur` on the previously
            // focused sibling, and `relatedTarget` is null for a couple of
            // focus-loss cases (browser chrome, disabled targets); the
            // `contains` check keeps autoplay paused while tabbing through
            // stations so a keyboard user's active station never jumps
            // under them.
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              resume();
            }
          }}
          className="no-scrollbar overflow-x-auto pb-2.5"
          style={{ marginTop: 'clamp(28px,4vw,52px)' }}
        >
          <div className="relative" style={{ minWidth: 960, height: 330 }}>
            <svg
              viewBox="0 0 1000 320"
              preserveAspectRatio="none"
              aria-hidden="true"
              className="absolute inset-0 h-full w-full"
            >
              <path
                d={STORY_PATH}
                fill="none"
                stroke="var(--color-border-3)"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeDasharray="9 9"
              />
            </svg>

            {STORY_STATIONS.map((s, index) => {
              const isDestination = index === STATION_COUNT - 1;
              const isActive = index === active;
              const title = t(`homepage.story.steps.${index + 1}.title`);
              const dotSize = isDestination ? 17 : 15;
              const labelTransform = s.labelSide === 'below' ? '26px' : 'calc(-100% - 20px)';

              return (
                <div key={s.time}>
                  <button
                    type="button"
                    onClick={() => jumpTo(index)}
                    aria-label={`${s.time} ${title}`}
                    aria-current={isActive ? 'step' : undefined}
                    className="absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer"
                    style={{ left: `${s.leftPct}%`, top: `${s.topPct}%` }}
                  >
                    <span
                      className="block rounded-full"
                      style={{
                        width: dotSize,
                        height: dotSize,
                        background: isDestination ? 'var(--color-ink)' : 'var(--color-terracotta)',
                        border: '3px solid var(--color-cream-warm)',
                      }}
                    />
                  </button>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -translate-x-1/2 text-center"
                    style={{
                      left: `${s.leftPct}%`,
                      top: `${s.topPct}%`,
                      transform: `translate(-50%, ${labelTransform})`,
                      width: s.labelSide === 'below' ? 170 : 180,
                    }}
                  >
                    <div
                      className="font-mono text-xs font-medium"
                      style={{
                        color: isDestination ? 'var(--color-ink)' : 'var(--color-terracotta)',
                      }}
                    >
                      {s.time}
                    </div>
                    <div className="mt-[3px] font-display text-[15.5px] font-semibold">{title}</div>
                  </div>
                </div>
              );
            })}

            <div
              data-testid="story-bag"
              className="absolute z-[4]"
              style={{
                left: `${station.leftPct}%`,
                top: `${station.topPct}%`,
                transform: `translate(-50%, calc(-50% ${bagAboveDot ? '-' : '+'} 46px))`,
                transition:
                  'left .9s cubic-bezier(.5,.05,.2,1), top .9s cubic-bezier(.5,.05,.2,1), transform .9s cubic-bezier(.5,.05,.2,1)',
              }}
            >
              <div
                className="flex items-center justify-center rounded-full bg-terracotta shadow-bag-marker"
                style={{
                  width: 58,
                  height: 58,
                  animation: 'bob 2.4s ease-in-out infinite',
                  transformOrigin: 'center',
                }}
              >
                <ShoppingBagIcon size={28} className="text-cream" />
              </div>
            </div>
          </div>
        </div>

        <Reveal
          as="div"
          index={0}
          className="grid items-stretch gap-4"
          style={{
            marginTop: 'clamp(20px,3vw,34px)',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,420px), 1fr))',
          }}
        >
          <div
            className="rounded-[18px] border border-border-1 bg-cream px-[26px] py-6"
            style={{ minHeight: 132 }}
          >
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-xs tracking-[0.1em] text-terracotta">
                {station.time}
              </span>
              <span className="h-px flex-1 bg-border-1" />
              <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted-3">
                {t('homepage.story.stepCounter', { index: active + 1, count: STATION_COUNT })}
              </span>
            </div>
            <div
              data-testid="story-panel-title"
              className="mt-3 font-display font-semibold"
              style={{ fontSize: 'clamp(19px,1.9vw,25px)' }}
            >
              {t(`homepage.story.steps.${stepKey}.title`)}
            </div>
            <p
              data-testid="story-panel-text"
              className="mt-2 text-[15.5px] leading-[1.55] text-body-text"
            >
              {t(`homepage.story.steps.${stepKey}.text`, STEP_INTERPOLATION)}
            </p>
          </div>
          <div
            className="flex flex-col justify-center rounded-[18px] border border-border-1 bg-white px-6 py-[22px]"
            style={{ minHeight: 132 }}
          >
            <div className="font-mono text-[10.5px] uppercase tracking-[0.11em] text-muted-2">
              {t(`homepage.story.steps.${stepKey}.chipLabel`)}
            </div>
            <div
              data-testid="story-chip-value"
              className="mt-2 font-display font-bold text-ink"
              style={{ fontSize: 'clamp(24px,2.6vw,34px)' }}
            >
              {active === STEP_4_INDEX
                ? EXAMPLE_CODE
                : t(`homepage.story.steps.${stepKey}.chipValue`, STEP_INTERPOLATION)}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
