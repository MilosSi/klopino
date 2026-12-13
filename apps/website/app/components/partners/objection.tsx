/**
 * /partneri §05 "A šta ako se ne proda?" — deliberately
 * compact, ink-deep objection-handling section. The section title names the
 * owner's real fear as a question instead of avoiding it; the lead answers
 * it (nothing lost, you just tried), and four amber-checkmark rows back it
 * with the concrete mechanics (no stock, no fee on unsold bags, strikes on
 * no-shows, payment never passes through the platform).
 */
import { useTranslation } from 'react-i18next';
import { Reveal } from '../use-reveal';

const ITEM_KEYS = ['1', '2', '3', '4'] as const;

function CheckIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="mt-0.5 flex-none text-amber"
    >
      <path d="M4 12.5l5 5L20 6.5" />
    </svg>
  );
}

export function Objection() {
  const { t } = useTranslation('website');

  return (
    <section id="rizik" className="relative overflow-hidden bg-ink-deep text-dark-heading">
      <div
        className="relative mx-auto max-w-[1180px]"
        style={{ padding: 'clamp(46px,5.5vw,78px) clamp(24px,5vw,64px)' }}
      >
        <Reveal
          as="div"
          index={0}
          className="grid items-center gap-[clamp(28px,4vw,56px)]"
          style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,300px), 1fr))' }}
        >
          <div>
            <div className="font-mono text-xs uppercase tracking-[0.14em] text-amber">
              {t('partnersPage.objection.eyebrow')}
            </div>
            <h2
              className="mt-3.5 font-display font-semibold"
              style={{
                fontSize: 'clamp(28px,3.6vw,46px)',
                lineHeight: 1.05,
                letterSpacing: '-0.025em',
              }}
            >
              {t('partnersPage.objection.title')}
            </h2>
            <p className="mt-4 max-w-[430px] text-base leading-[1.6] text-dark-body">
              {t('partnersPage.objection.lead')}
            </p>
          </div>
          <div className="flex flex-col gap-[9px]">
            {ITEM_KEYS.map((key) => (
              <div
                key={key}
                className="flex items-start gap-[13px] rounded-[15px] border border-[#392E26] bg-ink-panel px-[19px] py-4"
              >
                <CheckIcon />
                <div>
                  <span className="font-display text-[16.5px] font-semibold">
                    {t(`partnersPage.objection.items.${key}.bold`)}
                  </span>{' '}
                  <span className="text-[15px] text-dark-body-2">
                    {t(`partnersPage.objection.items.${key}.rest`)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
