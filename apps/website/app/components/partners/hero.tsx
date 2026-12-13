/**
 * /partneri hero. Terracotta, 4 floating food icons,
 * bottom wave. Left: eyebrow / two-line H1 / lead with a bold middle phrase /
 * primary+ghost CTAs / two trust lines. Right: the value-chain visual — a
 * food-art card plus the "Šta se dalje dešava" 2×2 widget, an auto-advancing
 * SEQUENCE (not user-driven) that tells the "kraj dana → Klopino → gost →
 * naplaćeno" story before any copy is read.
 *
 * The ghost CTA ("Kako radi Klopino →") targets `#racun`, section 02
 * (the hook), which is what "how it works" should scroll to first.
 */
import type { ComponentType, CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Wave } from '../wave';
import { PillLink } from '../pill-link';
import { Reveal } from '../use-reveal';
import { useAutoAdvance } from '../use-auto-advance';
import { BowlIcon, BreadIcon, BurgerIcon, CoffeeIcon, type FoodIconProps } from '../food-icons';
import {
  CHAIN_INTERVAL_MS,
  HERO_ITEM_COUNT,
  HERO_PHOTO_TIME,
  PANEL_OFFER_BAGS,
} from '../../config/partners-content';
import { FoodArt } from '../food-art';

const CHAIN_CELL_COUNT = 4;
/** Under `prefers-reduced-motion: reduce` the chain widget's timer never
    runs, so it must initialize to its FINAL state (cell 4) instead of cell 1 — otherwise cells 2-4 stay in the
    dim "not reached" style forever, which measured 2.36:1 contrast. */
const CHAIN_REDUCED_MOTION_INITIAL = 3;

/** Scattered background decoration — position/size/opacity/animation are fixed
    by the design (4 icons; two are anchored
    by `right`/`bottom` instead of `left`/`top`, unlike the homepage's set
    which only ever uses left/top). */
const HERO_ICONS: ReadonlyArray<{
  Icon: ComponentType<FoodIconProps>;
  size: number;
  style: CSSProperties;
}> = [
  {
    Icon: CoffeeIcon,
    size: 44,
    style: { left: '5%', top: '18%', opacity: 0.15, animation: 'fl1 9s ease-in-out infinite' },
  },
  {
    Icon: BurgerIcon,
    size: 38,
    style: {
      left: '21%',
      bottom: '22%',
      opacity: 0.13,
      animation: 'fl2 11s ease-in-out infinite .8s',
    },
  },
  {
    Icon: BowlIcon,
    size: 36,
    style: { left: '41%', top: '7%', opacity: 0.12, animation: 'fl3 10s ease-in-out infinite .3s' },
  },
  {
    Icon: BreadIcon,
    size: 42,
    style: {
      right: '5%',
      bottom: '16%',
      opacity: 0.13,
      animation: 'fl2 12s ease-in-out infinite 1.1s',
    },
  },
];

function ArrowIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

type ChainCellState = 'active' | 'reached' | 'not-reached';

interface ChainCellStyle {
  background: string;
  borderColor: string;
  color: string;
  labelColor: string;
}

/** Colors per cell state (hero "Cell states"): active =
    terracotta bg / white text; reached = sand bg / ink text / sand-text
    label; not reached = cream-warm bg / border-1 / muted-3 (one shared
    `--muted-3` for both label and value rather than a one-off shade). */
const CHAIN_STYLES: Record<ChainCellState, ChainCellStyle> = {
  active: {
    background: 'var(--color-terracotta)',
    borderColor: 'var(--color-terracotta)',
    color: '#FFFFFF',
    labelColor: 'rgba(253,239,230,0.75)',
  },
  reached: {
    background: 'var(--color-sand)',
    borderColor: 'var(--color-sand-border)',
    color: 'var(--color-ink)',
    labelColor: 'var(--color-sand-text)',
  },
  'not-reached': {
    background: 'var(--color-cream-warm)',
    borderColor: 'var(--color-border-1)',
    color: 'var(--color-muted-3)',
    labelColor: 'var(--color-muted-3)',
  },
};

function chainCellState(index: number, active: number): ChainCellState {
  if (index === active) return 'active';
  if (index < active) return 'reached';
  return 'not-reached';
}

/** Cells 1-2 interpolate a count ({{count}} kom. / {{count}} kese); cells
    3-4 have no placeholder in their i18n value string, so passing an
    interpolation object for them is simply ignored by i18next. */
const CHAIN_CELL_INTERPOLATION: ReadonlyArray<{ count: string } | undefined> = [
  { count: HERO_ITEM_COUNT },
  { count: PANEL_OFFER_BAGS },
  undefined,
  undefined,
];

const CHAIN_CELL_NUMBERS = [1, 2, 3, 4] as const;

export function PartnersHero() {
  const { t } = useTranslation('website');
  const { active } = useAutoAdvance(CHAIN_CELL_COUNT, CHAIN_INTERVAL_MS, {
    reducedMotionInitial: CHAIN_REDUCED_MOTION_INITIAL,
  });

  return (
    <section className="relative overflow-hidden bg-terracotta">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 text-cream">
        {HERO_ICONS.map(({ Icon, size, style }, index) => (
          <div key={index} className="absolute" style={style}>
            <Icon size={size} />
          </div>
        ))}
      </div>

      <div
        className="relative z-[2] mx-auto grid max-w-[1320px] items-center"
        style={{
          // `min(100%, 380px)` -- not a bare `380px` -- as the track minimum:
          // a fixed-length minmax() minimum never shrinks below itself, which
          // would stretch this section wider than a narrow viewport. Same
          // pattern as the homepage's hero/venues/problem grids.
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,380px), 1fr))',
          gap: 'clamp(34px,4.5vw,60px)',
          padding: 'clamp(44px,5.5vw,80px) clamp(24px,5vw,64px) clamp(104px,12vw,168px)',
        }}
      >
        <div>
          <Reveal
            as="div"
            index={0}
            className="inline-flex items-center gap-[9px] font-mono text-xs uppercase tracking-[0.13em] text-peach"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-amber" />
            {t('partnersPage.hero.eyebrow')}
          </Reveal>
          <Reveal
            as="h1"
            index={1}
            className="mt-5 font-display font-semibold text-cream"
            style={{ fontSize: 'clamp(40px,5.4vw,76px)', lineHeight: 1, letterSpacing: '-0.025em' }}
          >
            {t('partnersPage.hero.titleLine1')}
            <br />
            {t('partnersPage.hero.titleLine2')}
          </Reveal>
          <Reveal
            as="p"
            index={2}
            className="mt-[22px] max-w-[490px] text-[rgba(253,239,230,0.9)]"
            style={{ fontSize: 'clamp(16.5px,1.32vw,19.5px)', lineHeight: 1.58 }}
          >
            {t('partnersPage.hero.leadBefore')}{' '}
            <strong className="font-semibold text-cream">{t('partnersPage.hero.leadBold')}</strong>{' '}
            {t('partnersPage.hero.leadAfter')}
          </Reveal>
          <Reveal as="div" index={3} className="mt-[30px] flex flex-wrap gap-3">
            <PillLink href="#probaj" variant="cream" className="h-[54px] px-[27px] text-base">
              {t('partnersPage.hero.ctaPrimary')}
            </PillLink>
            <PillLink
              href="#racun"
              variant="ghost-dark"
              className="h-[54px] gap-[9px] px-[25px] text-base"
            >
              {t('partnersPage.hero.ctaSecondary')}
              <ArrowIcon />
            </PillLink>
          </Reveal>
          <Reveal
            as="div"
            index={4}
            className="mt-8 flex flex-wrap gap-[clamp(14px,2.4vw,28px)] border-t border-[rgba(253,239,230,0.3)] pt-[22px] text-[14.5px] text-[rgba(253,239,230,0.84)]"
          >
            <span>
              <strong className="font-semibold text-cream">
                {t('partnersPage.hero.trust1Bold')}
              </strong>{' '}
              {t('partnersPage.hero.trust1Rest')}
            </span>
            <span>
              <strong className="font-semibold text-cream">
                {t('partnersPage.hero.trust2Bold')}
              </strong>{' '}
              {t('partnersPage.hero.trust2Rest')}
            </span>
          </Reveal>
        </div>

        <Reveal
          as="div"
          index={2}
          className="relative justify-self-center"
          style={{ width: 'min(460px,100%)' }}
        >
          <div className="relative overflow-hidden rounded-[20px] shadow-[0_30px_66px_rgba(27,22,19,0.42)]">
            <div style={{ height: 'clamp(180px,22vw,236px)' }}>
              <FoodArt
                icon={BreadIcon}
                tone="ink"
                label={t('partnersPage.hero.photo.alt')}
                className="items-start pt-[5%]"
              />
            </div>
            {/* Bottom gradient overlay: the caption stays legible over the artwork
                without a solid scrim. */}
            <div
              className="absolute inset-0"
              style={{
                background: 'linear-gradient(to top, rgba(27,22,19,0.82), rgba(27,22,19,0.12) 62%)',
              }}
            />
            <div className="absolute inset-x-0 bottom-0 px-[18px] py-4">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.11em] text-peach">
                {HERO_PHOTO_TIME} · {t('partnersPage.hero.photo.caption')}
              </div>
              <div
                className="mt-1 font-display font-semibold text-cream"
                style={{ fontSize: 'clamp(19px,2vw,23px)' }}
              >
                {t('partnersPage.hero.photo.title', { count: HERO_ITEM_COUNT })}
              </div>
            </div>
          </div>

          <div className="mt-3 rounded-[20px] bg-cream px-5 pb-5 pt-[18px] shadow-[0_24px_54px_rgba(27,22,19,0.3)]">
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-[10.5px] uppercase tracking-[0.11em] text-muted-2">
                {t('partnersPage.hero.chain.title')}
              </span>
              <span className="h-px flex-1 bg-border-1" />
            </div>

            {/* Layout constraint -- do not "improve" this: the
                grid is explicitly `repeat(2, 1fr)`, never `auto-fit`.
                `auto-fit` resolves 4 cells to 3 columns at common widths and
                orphans the 4th cell onto its own row; the "1 ·"-"4 ·" label
                prefixes carry the step order, so a strict 2×2 always reads
                correctly regardless of width. */}
            <div className="mt-3.5 grid gap-2" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
              {CHAIN_CELL_NUMBERS.map((cellNumber) => {
                const index = cellNumber - 1;
                const state = chainCellState(index, active);
                const styles = CHAIN_STYLES[state];
                return (
                  <div
                    key={cellNumber}
                    data-testid={`chain-cell-${cellNumber}`}
                    data-state={state}
                    className="min-w-0 rounded-[13px] px-2.5 py-[11px] text-center transition-[background,border-color] duration-500"
                    style={{
                      background: styles.background,
                      borderWidth: 1,
                      borderStyle: 'solid',
                      borderColor: styles.borderColor,
                    }}
                  >
                    <div
                      className="font-mono text-[9.5px] uppercase tracking-[0.08em] transition-colors duration-500"
                      style={{ color: styles.labelColor }}
                    >
                      {t(`partnersPage.hero.chain.cells.${cellNumber}.label`)}
                    </div>
                    <div
                      className="mt-1 font-display font-bold transition-colors duration-500"
                      style={{ fontSize: 'clamp(13px,1.3vw,15px)', color: styles.color }}
                    >
                      {t(
                        `partnersPage.hero.chain.cells.${cellNumber}.value`,
                        CHAIN_CELL_INTERPOLATION[index],
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              data-testid="chain-caption"
              className="mt-3.5 text-[13.5px] leading-[1.5] text-body-text"
            >
              {t(`partnersPage.hero.chain.captions.${active + 1}`)}
            </div>
          </div>
        </Reveal>
      </div>

      <Wave
        variant="section"
        className="absolute inset-x-0 bottom-[-1px] z-[3] block w-full h-[clamp(52px,7vw,96px)]"
      />
    </section>
  );
}
