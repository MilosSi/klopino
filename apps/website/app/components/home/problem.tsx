/**
 * The problem section — the darkest ink background, a
 * two-line H2 + amber pull quote on the left, and the torn-receipt card (the
 * section's emotional device) on the right: what didn't sell tonight, tallied
 * as "→ u kese" — where the unsold items go, not struck through, so the card
 * does not read as "leftovers".
 */
import { useTranslation } from 'react-i18next';
import { Reveal } from '../use-reveal';
import {
  EXAMPLE_ITEM_COUNT,
  EXAMPLE_RECEIPT_TIME,
  RECEIPT_QUANTITIES,
} from '../../config/home-content';

const RECEIPT_ITEM_KEYS = ['1', '2', '3', '4'] as const;

export function Problem() {
  const { t } = useTranslation('website');

  return (
    <section className="relative overflow-hidden bg-ink-deep text-dark-heading">
      <div
        className="relative z-[1] mx-auto grid max-w-[1180px] items-center gap-[clamp(32px,5vw,64px)]"
        style={{
          // `min(100%, 300px)` guards against the same grid-blowout hazard
          // as hero.tsx -- a bare px minimum never shrinks below itself.
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,300px), 1fr))',
          padding: 'clamp(56px,6.5vw,92px) clamp(24px,5vw,64px)',
        }}
      >
        <div>
          <Reveal
            as="h2"
            index={0}
            className="font-display font-semibold"
            style={{
              fontSize: 'clamp(29px,3.4vw,46px)',
              lineHeight: 1.1,
              letterSpacing: '-0.02em',
            }}
          >
            {t('homepage.problem.titleLine1')}
            <br />
            {t('homepage.problem.titleLine2')}
          </Reveal>
          <Reveal
            as="p"
            index={1}
            className="mt-5 font-display italic text-amber"
            style={{ fontSize: 'clamp(18px,1.7vw,23px)', lineHeight: 1.4 }}
          >
            {t('homepage.problem.quote')}
          </Reveal>
        </div>

        <Reveal as="div" index={1} className="w-full max-w-[360px] justify-self-center">
          <div
            className="bg-cream px-6 pb-5 pt-[22px] text-ink shadow-receipt"
            style={{ borderTop: '6px dashed #1B1613', transform: 'rotate(1.4deg)' }}
          >
            <div className="flex justify-between font-mono text-[10.5px] uppercase tracking-[0.1em] text-muted-2">
              <span>{t('homepage.problem.receipt.header')}</span>
              <span>{EXAMPLE_RECEIPT_TIME}</span>
            </div>
            <div className="mt-3.5 flex flex-col gap-2 font-mono text-[13px]">
              {RECEIPT_ITEM_KEYS.map((key, index) => (
                <div key={key} className="flex justify-between">
                  <span>{t(`homepage.problem.receipt.items.${key}`)}</span>
                  <span className="text-muted">{RECEIPT_QUANTITIES[index]}</span>
                </div>
              ))}
            </div>
            <div className="my-3.5 h-px bg-border-1" />
            <div className="flex items-center justify-between font-mono text-[12.5px]">
              <span className="text-muted">
                {t('homepage.problem.receipt.total', { count: EXAMPLE_ITEM_COUNT })}
              </span>
              <span className="text-[#7D6D57]">{t('homepage.problem.receipt.toBin')}</span>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
