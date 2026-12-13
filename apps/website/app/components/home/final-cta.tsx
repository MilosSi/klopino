/**
 * The final CTA section — terracotta bg entered
 * through the cream wave flipped at the top edge, two floating food icons,
 * and the app-download / partner CTAs. O7: the
 * primary CTA is a store-download action ("Preuzmi aplikacije") anchored at
 * `/#footer` — the footer's Aplikacija column is where the real store links
 * will live once the apps are published (O3). The ghost CTA routes to
 * the /partneri page.
 */
import { useTranslation } from 'react-i18next';
import { Wave } from '../wave';
import { Reveal } from '../use-reveal';
import { PillLink } from '../pill-link';
import { BreadIcon, CoffeeIcon } from '../food-icons';

export function FinalCta() {
  const { t } = useTranslation('website');

  return (
    <section id="kraj" className="relative overflow-hidden bg-terracotta text-terracotta-tint">
      <Wave
        variant="cta"
        flip
        className="absolute inset-x-0 top-[-1px] z-[2] block h-[clamp(42px,5.5vw,74px)] w-full"
      />

      <div aria-hidden="true" className="pointer-events-none absolute inset-0 text-cream">
        <div
          className="absolute"
          style={{
            left: '8%',
            bottom: '14%',
            opacity: 0.15,
            animation: 'fl1 10s ease-in-out infinite',
          }}
        >
          <BreadIcon size={44} />
        </div>
        <div
          className="absolute"
          style={{
            right: '9%',
            top: '26%',
            opacity: 0.14,
            animation: 'fl2 11s ease-in-out infinite .7s',
          }}
        >
          <CoffeeIcon size={40} />
        </div>
      </div>

      <div
        className="relative z-[3] mx-auto flex max-w-[900px] flex-col items-center text-center"
        style={{ padding: 'clamp(84px,10vw,150px) clamp(24px,5vw,64px) clamp(66px,8vw,110px)' }}
      >
        <Reveal
          as="p"
          index={0}
          className="font-display italic"
          style={{ fontSize: 'clamp(17px,1.6vw,21px)', color: 'rgba(253,239,230,0.8)' }}
        >
          {t('homepage.cta.lead')}
        </Reveal>
        <Reveal
          as="h2"
          index={1}
          className="mt-4 max-w-[15ch] font-display font-semibold text-cream"
          style={{ fontSize: 'clamp(34px,5vw,68px)', lineHeight: 1.02, letterSpacing: '-0.03em' }}
        >
          {t('homepage.cta.title')}
        </Reveal>
        <Reveal as="div" index={2} className="mt-8 flex flex-wrap justify-center gap-3">
          {/* Apps aren't in the stores yet, so this anchors to the footer's
              Aplikacija column instead -- becomes real store links at
              launch (O3). */}
          <PillLink href="/#footer" variant="cream" className="h-[56px] px-[30px] text-[16.5px]">
            {t('homepage.cta.primary')}
          </PillLink>
          <PillLink href="/partneri" variant="ghost-dark" className="h-[56px] px-7 text-[16.5px]">
            {t('homepage.cta.secondary')}
          </PillLink>
        </Reveal>
        <Reveal
          as="div"
          index={3}
          className="mt-6 font-mono text-[11.5px] uppercase tracking-[0.11em]"
          style={{ color: 'rgba(253,239,230,0.65)' }}
        >
          {t('homepage.cta.finePrint')}
        </Reveal>
      </div>
    </section>
  );
}
