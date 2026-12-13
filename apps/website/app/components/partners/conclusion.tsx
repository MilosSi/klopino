/**
 * /partneri §09 conclusion — a short, centered, low-height
 * band that closes the page's argument, flowing straight into the footer on
 * the same ink-deep background (no wave/seam between them).
 */
import { useTranslation } from 'react-i18next';
import { Reveal } from '../use-reveal';
import { PillLink } from '../pill-link';

function ArrowIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

export function Conclusion() {
  const { t } = useTranslation('website');

  return (
    <section className="bg-ink-deep text-dark-heading">
      <Reveal
        as="div"
        index={0}
        className="mx-auto text-center"
        style={{
          maxWidth: 900,
          padding: 'clamp(48px,6vw,88px) clamp(24px,5vw,64px) clamp(38px,4.5vw,64px)',
        }}
      >
        <h2
          className="m-0 font-display font-semibold"
          style={{ fontSize: 'clamp(26px,3.6vw,46px)', lineHeight: 1.1, letterSpacing: '-0.025em' }}
        >
          {t('partnersPage.conclusion.statementLine1')}
          <br />
          {t('partnersPage.conclusion.statementLine2')}
        </h2>
        <PillLink
          href="#probaj"
          variant="terracotta"
          className="mt-[26px] h-[54px] gap-2.5 px-7 text-[16.5px]"
        >
          {t('partnersPage.conclusion.cta')}
          <ArrowIcon />
        </PillLink>
      </Reveal>
    </section>
  );
}
