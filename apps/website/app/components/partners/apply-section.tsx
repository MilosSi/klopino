/**
 * /partneri §08 "Hajde da probamo." + form — terracotta,
 * floating icons, wave into the dark footer. Left column: H2/lead and the
 * four onboarding steps (Mono numerals, no boxes -- deliberately not the
 * hero/journey's card treatment). Right column: `<LeadForm>`
 * (a separate component -- this section only lays out its slot).
 */
import { useTranslation } from 'react-i18next';
import { Wave } from '../wave';
import { Reveal } from '../use-reveal';
import { BreadIcon, CoffeeIcon } from '../food-icons';
import { LeadForm } from './lead-form';

const STEP_KEYS = ['1', '2', '3', '4'] as const;

export function ApplySection() {
  const { t } = useTranslation('website');

  return (
    <section id="probaj" className="relative overflow-hidden bg-terracotta text-cream">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 text-cream">
        {/* Floating icons (identical to the shared BreadIcon/CoffeeIcon
            shapes); positions and timings are fixed by the design. */}
        <div
          className="absolute"
          style={{
            left: '6%',
            bottom: '11%',
            opacity: 0.14,
            animation: 'fl1 10s ease-in-out infinite',
          }}
        >
          <BreadIcon size={44} />
        </div>
        <div
          className="absolute"
          style={{
            right: '7%',
            top: '14%',
            opacity: 0.13,
            animation: 'fl2 11.5s ease-in-out infinite .7s',
          }}
        >
          <CoffeeIcon size={40} />
        </div>
      </div>

      <div
        className="relative z-[3] mx-auto grid items-start"
        style={{
          maxWidth: 1180,
          padding: 'clamp(54px,6.5vw,98px) clamp(24px,5vw,64px)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,330px), 1fr))',
          gap: 'clamp(32px,5vw,60px)',
        }}
      >
        <div>
          <Reveal
            as="h2"
            index={0}
            className="font-display font-semibold text-cream"
            style={{ fontSize: 'clamp(31px,4.4vw,58px)', lineHeight: 1, letterSpacing: '-0.03em' }}
          >
            {t('partnersPage.apply.title')}
          </Reveal>
          <Reveal
            as="p"
            index={1}
            className="mt-[18px] max-w-[420px] text-base leading-[1.58] text-[rgba(253,239,230,0.88)]"
          >
            {t('partnersPage.apply.lead')}
          </Reveal>

          <Reveal as="div" index={2} className="mt-7 flex flex-col">
            {STEP_KEYS.map((key, index) => {
              const isLast = index === STEP_KEYS.length - 1;
              return (
                <div
                  key={key}
                  className={`grid gap-3.5 ${isLast ? '' : 'pb-4'}`}
                  style={{ gridTemplateColumns: '34px 1fr' }}
                >
                  <span className="pt-[3px] font-mono text-xs text-peach">0{index + 1}</span>
                  <div>
                    <div className="font-display text-[17px] font-semibold text-cream">
                      {t(`partnersPage.apply.steps.${key}.title`)}
                    </div>
                    <div className="mt-[3px] text-[14.5px] text-[rgba(253,239,230,0.76)]">
                      {t(`partnersPage.apply.steps.${key}.body`)}
                    </div>
                  </div>
                </div>
              );
            })}
          </Reveal>

          {/* No mail-alternative line here: it would expose the recipient address in
              the page body; contact lives in the footer's Kontakt column instead. */}
        </div>

        <Reveal as="div" index={1}>
          <LeadForm />
        </Reveal>
      </div>

      <Wave
        variant="cta"
        fill="var(--color-ink-deep)"
        className="absolute inset-x-0 bottom-[-1px] z-[2] block w-full h-[clamp(40px,5vw,66px)]"
      />
    </section>
  );
}
