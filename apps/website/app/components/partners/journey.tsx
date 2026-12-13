/**
 * /partneri §03 "Ne dobijaš samo novac. Dobijaš nove goste." — the guest journey: 5 cards that light up in sequence
 * (auto-advance, `JOURNEY_INTERVAL_MS`), followed by a closing pull-quote
 * band with an ink CTA.
 *
 * Layout constraint (load-bearing — do not "improve" this): cards
 * sit in a WRAPPING FLEX row, `flex: 1 1 136px; min-width: 0; max-width:
 * 100%`, never a grid — a grid orphans the wrapped row instead of
 * stretching it to full width. Do not add a
 * decorative connector between the cards: on a fixed `viewBox` it can't
 * stay aligned with the cards at any width and breaks across wrapped rows.
 * The numbered labels ("Korak 01".."05") and the sequential fill alone
 * carry the order.
 *
 * Card states: a card is "reached" once
 * `active >= index` (NOT `index === active`-only -- there is no separate
 * "currently active" look here, unlike the hero's chain widget). Card 5
 * (index 4), when reached, additionally inverts to `--ink` bg / cream text /
 * amber icon -- the payoff landing visually, not just in copy.
 */
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { Reveal } from '../use-reveal';
import { useAutoAdvance } from '../use-auto-advance';
import { PillLink } from '../pill-link';
import { JOURNEY_INTERVAL_MS } from '../../config/partners-content';

const CARD_COUNT = 5;
const LAST_INDEX = CARD_COUNT - 1;
/** Under reduced motion the timer never runs, so the sequence must start at
    its FINAL state (all 5 reached, card 5 inverted) -- same reasoning as the
    hero's chain widget. */
const JOURNEY_REDUCED_MOTION_INITIAL = LAST_INDEX;

type CardState = 'not-reached' | 'reached' | 'reached-inverted';

interface CardStyle {
  background: string;
  borderColor: string;
  color: string;
  bodyColor: string;
  labelColor: string;
  iconBackground: string;
  iconColor: string;
  translateY: string;
}

/** Colors per card state. */
const CARD_STYLES: Record<CardState, CardStyle> = {
  'not-reached': {
    background: 'var(--color-inactive-bg, #EFE4D2)',
    borderColor: 'var(--color-inactive-br, #E4D8C4)',
    color: 'var(--color-muted-3)',
    bodyColor: '#b3a693',
    labelColor: '#b3a693',
    iconBackground: '#E4D8C4',
    iconColor: '#b3a693',
    translateY: '6px',
  },
  reached: {
    background: 'var(--color-cream)',
    borderColor: 'var(--color-border-3)',
    color: 'var(--color-ink)',
    bodyColor: 'var(--color-body-text)',
    labelColor: 'var(--color-muted-2)',
    iconBackground: 'var(--color-sand)',
    iconColor: 'var(--color-sand-text)',
    translateY: '0px',
  },
  'reached-inverted': {
    background: 'var(--color-ink)',
    borderColor: 'var(--color-ink)',
    color: 'var(--color-cream)',
    bodyColor: '#c4b6a5',
    labelColor: 'var(--color-amber)',
    iconBackground: '#392e26',
    iconColor: 'var(--color-amber)',
    translateY: '0px',
  },
};

function cardState(index: number, active: number): CardState {
  const reached = active >= index;
  if (!reached) return 'not-reached';
  return index === LAST_INDEX ? 'reached-inverted' : 'reached';
}

/** Step icons — each at its own stroke-width. Steps 2 and 4 happen to match the shared `ShoppingBagIcon`
    and `BowlIcon` shapes respectively, but neither shared icon supports the
    1.8 stroke-width this list uses (only `ShoppingBagIcon` accepts an
    override, and not to 1.8), so all 5 are redrawn locally at their exact
    weight -- same reasoning as `hook-section.tsx`'s local icon set. */
function PinIcon() {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 21s7-6.3 7-11a7 7 0 10-14 0c0 4.7 7 11 7 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </svg>
  );
}
function BagIcon() {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5.5 8h13l-1.2 11.2a2 2 0 01-2 1.8H8.7a2 2 0 01-2-1.8z" />
      <path d="M8.8 8V6a3.2 3.2 0 016.4 0v2" />
    </svg>
  );
}
function DoorIcon() {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 11l8-6 8 6" />
      <path d="M6 10.5V20h12v-9.5" />
      <path d="M10 20v-5h4v5" />
    </svg>
  );
}
function BowlEatIcon() {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3.5 11h17a8.5 8.5 0 01-17 0z" />
      <path d="M8.5 8c0-2 1-3 2-4M13.5 8c0-2 1-3 2-4" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 12.5l5 5L20 6.5" />
    </svg>
  );
}

const STEP_ICONS: ReadonlyArray<ComponentType> = [
  PinIcon,
  BagIcon,
  DoorIcon,
  BowlEatIcon,
  CheckIcon,
];
const STEP_KEYS = ['1', '2', '3', '4', '5'] as const;

export function Journey() {
  const { t } = useTranslation('website');
  const { active } = useAutoAdvance(CARD_COUNT, JOURNEY_INTERVAL_MS, {
    reducedMotionInitial: JOURNEY_REDUCED_MOTION_INITIAL,
  });

  return (
    <section id="gosti" className="border-y border-border-1 bg-cream-warm">
      <div
        className="mx-auto max-w-[1240px]"
        style={{ padding: 'clamp(54px,6.5vw,96px) clamp(24px,5vw,64px)' }}
      >
        <Reveal as="div" index={0} className="max-w-[700px]">
          <div className="font-mono text-xs uppercase tracking-[0.14em] text-muted-2">
            {t('partnersPage.journey.eyebrow')}
          </div>
          <h2
            className="mt-3.5 font-display font-semibold"
            style={{
              fontSize: 'clamp(30px,4.2vw,54px)',
              lineHeight: 1.03,
              letterSpacing: '-0.028em',
            }}
          >
            {t('partnersPage.journey.titleLine1')}
            <br />
            {t('partnersPage.journey.titleLine2')}
          </h2>
          <p className="mt-[18px] text-[16.5px] leading-[1.6] text-body-text">
            {t('partnersPage.journey.lead')}
          </p>
        </Reveal>

        <div className="relative mt-[clamp(32px,4.5vw,56px)]">
          <div className="relative flex flex-wrap" style={{ gap: 'clamp(12px,1.6vw,18px)' }}>
            {STEP_KEYS.map((key, index) => {
              const Icon = STEP_ICONS[index];
              const state = cardState(index, active);
              const styles = CARD_STYLES[state];
              const cardNumber = index + 1;
              return (
                <div
                  key={key}
                  data-testid={`journey-card-${cardNumber}`}
                  data-state={state}
                  className="rounded-[18px] transition-[background,border-color,transform] duration-500"
                  style={{
                    background: styles.background,
                    borderWidth: 1,
                    borderStyle: 'solid',
                    borderColor: styles.borderColor,
                    padding: '20px 18px 22px',
                    // Load-bearing sizing: wrapping flex, NOT a
                    // grid -- a grid orphans the wrapped row instead of
                    // stretching it to full width.
                    flex: '1 1 136px',
                    minWidth: 0,
                    maxWidth: '100%',
                    transform: `translateY(${styles.translateY})`,
                  }}
                >
                  <span
                    className="flex h-[38px] w-[38px] items-center justify-center rounded-full transition-colors duration-500"
                    style={{ background: styles.iconBackground, color: styles.iconColor }}
                  >
                    <Icon />
                  </span>
                  <div
                    className="mt-3.5 font-mono text-[10.5px] uppercase tracking-[0.09em] transition-colors duration-500"
                    style={{ color: styles.labelColor }}
                  >
                    {t(`partnersPage.journey.steps.${key}.label`)}
                  </div>
                  <div
                    className="mt-1 font-display text-[17px] font-semibold transition-colors duration-500"
                    style={{ color: styles.color }}
                  >
                    {t(`partnersPage.journey.steps.${key}.title`)}
                  </div>
                  <p
                    className="mt-1.5 text-[13.5px] leading-[1.5] transition-colors duration-500"
                    style={{ color: styles.bodyColor }}
                  >
                    {t(`partnersPage.journey.steps.${key}.body`)}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        <Reveal
          as="div"
          index={0}
          className="mt-[clamp(24px,3vw,36px)] flex flex-wrap items-center justify-between gap-[18px] rounded-[18px] border border-border-3 bg-cream px-6 py-5"
        >
          <p
            className="m-0 max-w-[640px] font-display italic font-medium"
            style={{ fontSize: 'clamp(17px,1.8vw,22px)', lineHeight: 1.35 }}
          >
            {t('partnersPage.journey.quote')}
          </p>
          <PillLink
            href="#probaj"
            variant="terracotta"
            className="h-[46px] flex-none bg-ink px-[22px] text-[15px] text-cream hover:bg-terracotta hover:text-white"
          >
            {t('partnersPage.journey.cta')}
          </PillLink>
        </Reveal>
      </div>
    </section>
  );
}
