/**
 * /partneri §07 scarcity band — a short cream-warm
 * transition strip, deliberately replacing a social-proof section: there
 * are no real partners or testimonials yet, so none were invented.
 */
import { useTranslation } from 'react-i18next';
import { Reveal } from '../use-reveal';
import { PillLink } from '../pill-link';

function PinIcon() {
  return (
    <svg
      width="20"
      height="20"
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

export function Scarcity() {
  const { t } = useTranslation('website');

  return (
    <section className="border-y border-border-1 bg-cream-warm">
      <Reveal
        as="div"
        index={0}
        className="mx-auto flex flex-wrap items-center justify-between gap-5"
        style={{ maxWidth: 1240, padding: 'clamp(28px,3.4vw,46px) clamp(24px,5vw,64px)' }}
      >
        <div className="flex max-w-[720px] items-start gap-4">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full border border-border-3 bg-cream text-terracotta">
            <PinIcon />
          </span>
          <div>
            <h2
              className="m-0 font-display font-semibold"
              style={{ fontSize: 'clamp(18px,1.9vw,23px)', lineHeight: 1.25 }}
            >
              {t('partnersPage.scarcity.title')}
            </h2>
            <p className="mt-1.5 text-[15px] leading-[1.55] text-body-text">
              {t('partnersPage.scarcity.body')}
            </p>
          </div>
        </div>
        <PillLink href="#probaj" variant="terracotta" className="h-12 flex-none px-6 text-[15px]">
          {t('partnersPage.scarcity.cta')}
        </PillLink>
      </Reveal>
    </section>
  );
}
