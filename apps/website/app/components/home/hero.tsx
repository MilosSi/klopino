/**
 * The hero section — solid terracotta, floating food
 * icons, the H1/paragraph/CTA left column, and a phone mockup of the
 * "Otkrij" (discover) screen on the right, closed off by the cream wave.
 */
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { Wave } from '../wave';
import { PillLink } from '../pill-link';
import {
  BowlIcon,
  BreadIcon,
  BurgerIcon,
  CakeIcon,
  CherriesIcon,
  CoffeeIcon,
  IceCreamIcon,
  PizzaIcon,
  ShoppingBagIcon,
  type FoodIconProps,
} from '../food-icons';
import appFeed from '../../images/app-feed.png';
import { FoodArt } from '../food-art';

/** Scattered background decoration. The first 8
    entries' positions, sizes, opacities and animation timing are fixed by
    the design; entries 9-14 extend the field using the remaining icon shapes
    (some repeated) at varied sizes/opacities. Every position keeps clear of the 20-75% horizontal / 15-60% vertical rectangle where
    the H1 + paragraph sit, hugging the edges and top/bottom gaps instead. */
const HERO_ICONS: ReadonlyArray<{
  Icon: ComponentType<FoodIconProps>;
  left: string;
  top: string;
  size: number;
  opacity: number;
  animation: string;
}> = [
  {
    Icon: CherriesIcon,
    left: '5%',
    top: '82%',
    size: 46,
    opacity: 0.17,
    animation: 'fl1 9s ease-in-out infinite',
  },
  {
    Icon: PizzaIcon,
    left: '33%',
    top: '86%',
    size: 38,
    opacity: 0.14,
    animation: 'fl2 11s ease-in-out infinite .8s',
  },
  {
    Icon: CoffeeIcon,
    left: '31%',
    top: '8%',
    size: 52,
    opacity: 0.13,
    animation: 'fl3 10s ease-in-out infinite .3s',
  },
  {
    Icon: BowlIcon,
    left: '46%',
    top: '62%',
    size: 40,
    opacity: 0.12,
    animation: 'fl1 12s ease-in-out infinite 1.4s',
  },
  {
    Icon: BreadIcon,
    left: '57%',
    top: '14%',
    size: 44,
    opacity: 0.15,
    animation: 'fl2 9.5s ease-in-out infinite .6s',
  },
  {
    Icon: IceCreamIcon,
    left: '71%',
    top: '70%',
    size: 36,
    opacity: 0.13,
    animation: 'fl3 11.5s ease-in-out infinite 1.1s',
  },
  {
    Icon: BurgerIcon,
    left: '86%',
    top: '20%',
    size: 48,
    opacity: 0.14,
    animation: 'fl1 10.5s ease-in-out infinite .2s',
  },
  {
    Icon: CakeIcon,
    left: '93%',
    top: '58%',
    size: 34,
    opacity: 0.12,
    animation: 'fl2 12.5s ease-in-out infinite .9s',
  },
  {
    Icon: ShoppingBagIcon,
    left: '10%',
    top: '45%',
    size: 26,
    opacity: 0.11,
    animation: 'fl2 10.2s ease-in-out infinite .5s',
  },
  {
    Icon: CherriesIcon,
    left: '80%',
    top: '12%',
    size: 60,
    opacity: 0.14,
    animation: 'fl1 9.8s ease-in-out infinite 1.3s',
  },
  {
    Icon: BreadIcon,
    left: '4%',
    top: '30%',
    size: 32,
    opacity: 0.16,
    animation: 'fl3 11.2s ease-in-out infinite .1s',
  },
  {
    Icon: BurgerIcon,
    left: '90%',
    top: '68%',
    size: 64,
    opacity: 0.1,
    animation: 'fl2 12s ease-in-out infinite 1.8s',
  },
  {
    Icon: CoffeeIcon,
    left: '62%',
    top: '8%',
    size: 24,
    opacity: 0.18,
    animation: 'fl1 9.3s ease-in-out infinite .9s',
  },
  {
    Icon: CakeIcon,
    left: '96%',
    top: '88%',
    size: 40,
    opacity: 0.13,
    animation: 'fl3 10.8s ease-in-out infinite .3s',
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

function CheckIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 12.5l5 5L20 6.5" />
    </svg>
  );
}

export function Hero() {
  const { t } = useTranslation('website');

  return (
    <section id="vrh" className="relative overflow-hidden bg-terracotta">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 text-cream">
        {HERO_ICONS.map(({ Icon, left, top, size, opacity, animation }, index) => (
          <div key={index} className="absolute" style={{ left, top, opacity, animation }}>
            <Icon size={size} />
          </div>
        ))}
      </div>

      <div
        className="relative z-[2] mx-auto grid max-w-[1320px] items-center gap-[clamp(36px,5vw,64px)]"
        style={{
          // `min(100%, 340px)` -- not a bare `340px` -- as the track minimum:
          // a fixed-length minmax() minimum is a "grid blowout" hazard, it
          // does not shrink below itself even when the container (mobile
          // viewport minus padding) is narrower, which would stretch this
          // section (and, via document scrollWidth, the whole page) wider
          // than the viewport. Same pattern as the safe grids in story.tsx
          // and collage.tsx.
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,340px), 1fr))',
          padding: 'clamp(44px,5vw,76px) clamp(24px,5vw,64px) clamp(110px,13vw,180px)',
        }}
      >
        <div>
          <div className="inline-flex items-center gap-[9px] font-mono text-xs uppercase tracking-[0.13em] text-peach">
            <span className="h-1.5 w-1.5 rounded-full bg-amber" />
            {t('homepage.hero.eyebrow')}
          </div>
          <h1
            className="mt-5 font-display font-semibold text-cream"
            style={{ fontSize: 'clamp(44px,6vw,86px)', lineHeight: 1, letterSpacing: '-0.025em' }}
          >
            {t('homepage.hero.titleLine1')}
            <br />
            {t('homepage.hero.titleLine2')}
            <br />
            {t('homepage.hero.titleLine3')}
          </h1>
          <p
            className="mt-6 max-w-[440px] text-[rgba(253,239,230,0.86)]"
            style={{ fontSize: 'clamp(16.5px,1.3vw,19px)', lineHeight: 1.6 }}
          >
            {t('homepage.hero.paragraph')}
          </p>
          <div className="mt-[30px] flex flex-wrap gap-3">
            <PillLink href="/partneri" variant="cream" className="h-[54px] px-[27px] text-base">
              {t('homepage.hero.ctaPrimary')}
            </PillLink>
            <PillLink
              href="/#kako"
              variant="ghost-dark"
              className="h-[54px] gap-[9px] px-[25px] text-base"
            >
              {t('homepage.hero.ctaSecondary')}
              <ArrowIcon />
            </PillLink>
          </div>
        </div>

        <div className="relative justify-self-center">
          <div
            className="relative rounded-[42px] bg-ink p-[9px] shadow-phone-hero"
            style={{ width: 314, transform: 'rotate(-3deg)' }}
          >
            <div className="h-[582px] overflow-hidden rounded-[34px] bg-cream">
              <img
                src={appFeed}
                alt={t('homepage.hero.phone.alt')}
                className="h-full w-full object-cover object-top"
              />
            </div>
          </div>

          <div
            className="absolute right-[-30px] top-[34px] flex items-center gap-2 rounded-full bg-sand px-[14px] py-[9px] text-[13px] font-bold text-sand-text shadow-sticker"
            style={{ transform: 'rotate(5deg)', animation: 'fl3 7s ease-in-out infinite' }}
          >
            <CheckIcon />
            {t('homepage.hero.phone.stickerReserved')}
          </div>
          <div
            className="absolute bottom-[52px] left-[-38px] h-[88px] w-[88px] overflow-hidden rounded-full border-[5px] border-cream"
            style={{
              boxShadow: '0 14px 30px rgba(27,22,19,0.3)',
              transform: 'rotate(-6deg)',
              animation: 'fl1 8.5s ease-in-out infinite .5s',
            }}
          >
            <FoodArt icon={BreadIcon} tone="amber" scatter={false} />
          </div>
        </div>
      </div>

      <Wave
        variant="section"
        className="absolute inset-x-0 bottom-[-1px] z-[3] block w-full h-[clamp(52px,7vw,96px)]"
      />
    </section>
  );
}
