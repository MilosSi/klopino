/**
 * /partneri §06 "Šta dobijaš kao Klopino partner" — a
 * short, compact 3-column section: no card boxes, just a numbered hairline
 * rule + sand icon circle per item. Part of the page's deliberate rhythm --
 * not every idea gets a full-height section.
 */
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { Reveal } from '../use-reveal';

function TrendUpIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 18l6-6 4 3 6-8" />
      <path d="M15 7h5v5" />
    </svg>
  );
}
function GuestsIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16 20v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2" />
      <circle cx="9.5" cy="7.5" r="3.5" />
      <path d="M17 11.5a3.5 3.5 0 000-7" />
    </svg>
  );
}
function StarIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3l2.6 5.6 6 .8-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6L3.4 9.4l6-.8z" />
    </svg>
  );
}

const ITEMS: ReadonlyArray<{ key: string; number: string; Icon: ComponentType }> = [
  { key: '1', number: '01', Icon: TrendUpIcon },
  { key: '2', number: '02', Icon: GuestsIcon },
  { key: '3', number: '03', Icon: StarIcon },
];

export function Benefits() {
  const { t } = useTranslation('website');

  return (
    <section className="bg-cream">
      <div
        className="mx-auto max-w-[1240px]"
        style={{ padding: 'clamp(48px,5.5vw,82px) clamp(24px,5vw,64px)' }}
      >
        <Reveal
          as="h2"
          index={0}
          className="font-display font-semibold"
          style={{
            fontSize: 'clamp(27px,3.4vw,42px)',
            lineHeight: 1.06,
            letterSpacing: '-0.025em',
            maxWidth: '22ch',
          }}
        >
          {t('partnersPage.benefits.title')}
        </Reveal>

        <div className="mt-[clamp(24px,3vw,38px)] flex flex-wrap gap-[clamp(16px,2.2vw,26px)]">
          {ITEMS.map(({ key, number, Icon }, index) => (
            <Reveal
              as="div"
              index={index}
              key={key}
              className="min-w-0"
              style={{ flex: '1 1 290px' }}
            >
              <div className="flex items-center gap-3">
                <span className="font-mono text-xs text-terracotta">{number}</span>
                <span className="h-px flex-1 bg-border-1" />
                <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-sand text-sand-text">
                  <Icon />
                </span>
              </div>
              <div className="mt-3.5 font-display text-xl font-semibold">
                {t(`partnersPage.benefits.items.${key}.title`)}
              </div>
              <p className="mt-[7px] text-[15px] leading-[1.55] text-body-text">
                {t(`partnersPage.benefits.items.${key}.body`)}
              </p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
