/**
 * /partneri §02 "Ono što baciš, već si platio." — the hook:
 * unsold food is not neutral, the cost already left the till. This is the
 * STATIC part only — the calculator (ink panel, slider + price chips,
 * `sr-RS` number formatting, honesty-guardrail disclaimer) is a separate
 * task; this component exposes `calculatorSlot` as its mount point, rendered
 * full-width immediately after the two-column grid (cost card + three
 * outcomes) and still inside this section's container -- cost/outcomes row first,
 * then the ink calculator panel.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Reveal } from '../use-reveal';
import { OUTCOME_BIN_VALUE } from '../../config/partners-content';

const COST_ITEM_KEYS = ['1', '2', '3', '4'] as const;

/** Cost-list icons ("the cost already incurred"):
    Sastojci / Sati rada / Struja,gas,peć / Zakup i oprema. Drawn
    at their own stroke-width (1.8) -- the first
    icon happens to reuse the same burger-outline shape as the shared
    `BurgerIcon` in `food-icons.tsx`, but that shared icon fixes its stroke
    at 1.4 (only `ShoppingBagIcon` there accepts an override), so it's
    redrawn inline here at 1.8 instead of imported, to match this list's
    icons exactly. The other three (clock / bolt / house) aren't food shapes
    and have no equivalent in the shared set. */
function IngredientsIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      <path d="M4.5 9.5a7.5 4.5 0 0115 0z" />
      <path d="M4.5 12.5h15" />
      <path d="M4.5 15.5h15a4 4 0 01-4 4h-7a4 4 0 01-4-4z" />
    </svg>
  );
}
function ClockIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </svg>
  );
}
function BoltIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      <path d="M13 3l-8 11h6l-1 7 8-11h-6z" />
    </svg>
  );
}
function HouseIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      <path d="M4 11l8-6 8 6" />
      <path d="M6 10.5V20h12v-9.5" />
    </svg>
  );
}

const COST_ICONS = [IngredientsIcon, ClockIcon, BoltIcon, HouseIcon] as const;

export interface HookSectionProps {
  /** Mount point for the calculator (a later task): rendered full-width
      after the cost/outcomes grid, still inside `<section id="racun">`.
      Undefined renders nothing, which is what this component's own tests
      exercise -- the static content stands on its own. */
  calculatorSlot?: ReactNode;
}

export function HookSection({ calculatorSlot }: HookSectionProps) {
  const { t } = useTranslation('website');

  return (
    <section id="racun" className="bg-cream">
      <div
        className="mx-auto max-w-[1240px]"
        style={{ padding: 'clamp(54px,6.5vw,96px) clamp(24px,5vw,64px)' }}
      >
        <Reveal as="div" index={0} className="max-w-[660px]">
          <div className="font-mono text-xs uppercase tracking-[0.14em] text-muted-2">
            {t('partnersPage.hook.eyebrow')}
          </div>
          <h2
            className="mt-3.5 font-display font-semibold"
            style={{
              fontSize: 'clamp(31px,4.4vw,58px)',
              lineHeight: 1.02,
              letterSpacing: '-0.028em',
            }}
          >
            {t('partnersPage.hook.titleLine1')}
            <br />
            {t('partnersPage.hook.titleLine2')}
          </h2>
          <p className="mt-[18px] text-[16.5px] leading-[1.6] text-body-text">
            {t('partnersPage.hook.lead')}
          </p>
        </Reveal>

        <div
          className="mt-[clamp(30px,4vw,48px)] grid items-start gap-[clamp(18px,2.4vw,28px)]"
          style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,340px), 1fr))' }}
        >
          {/* Cost already incurred */}
          <Reveal
            as="div"
            index={0}
            className="rounded-[20px] border border-border-3 bg-cream-warm px-[26px] pb-[26px] pt-6"
          >
            <div className="font-mono text-[10.5px] uppercase tracking-[0.11em] text-muted-2">
              {t('partnersPage.hook.cost.label')}
            </div>
            <div className="mt-4 flex flex-col">
              {COST_ITEM_KEYS.map((key, index) => {
                const Icon = COST_ICONS[index];
                const isLast = index === COST_ITEM_KEYS.length - 1;
                return (
                  <div
                    key={key}
                    className={`flex items-center gap-[11px] py-[11px] ${isLast ? '' : 'border-b border-border-3'}`}
                  >
                    <span className="text-sand-text">
                      <Icon />
                    </span>
                    <span className="text-[15px]">{t(`partnersPage.hook.cost.items.${key}`)}</span>
                  </div>
                );
              })}
            </div>
            <div
              className="mt-4 pt-4 font-display text-[17px] font-semibold"
              style={{ borderTop: '2px dashed #C9B896' }}
            >
              {t('partnersPage.hook.cost.total')}
            </div>
          </Reveal>

          {/* Tri ishoda za isti tanjir */}
          <Reveal as="div" index={1} className="flex flex-col gap-2.5">
            <div className="mb-1 font-mono text-[10.5px] uppercase tracking-[0.11em] text-muted-2">
              {t('partnersPage.hook.outcomes.label')}
            </div>

            <div className="flex items-center justify-between gap-3.5 rounded-2xl border border-border-1 bg-white px-5 py-[17px]">
              <div className="min-w-0">
                <div className="font-display text-[17px] font-semibold">
                  {t('partnersPage.hook.outcomes.rows.1.title')}
                </div>
                <div className="mt-[3px] text-[13.5px] text-muted">
                  {t('partnersPage.hook.outcomes.rows.1.note')}
                </div>
              </div>
              <span className="flex-none font-display text-[17px] font-bold text-success-text">
                {t('partnersPage.hook.outcomes.rows.1.value')}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3.5 rounded-2xl border border-border-1 bg-white px-5 py-[17px]">
              <div className="min-w-0">
                <div className="font-display text-[17px] font-semibold text-[#7D6D57]">
                  {t('partnersPage.hook.outcomes.rows.2.title')}
                </div>
                <div className="mt-[3px] text-[13.5px] text-muted-2">
                  {t('partnersPage.hook.outcomes.rows.2.note')}
                </div>
              </div>
              {/* Row 2 has no i18n `value` key by design (config/partners-
                  content.ts) -- OUTCOME_BIN_VALUE is the struck-through
                  "0 RSD" figure, deliberately a locale-neutral constant
                  rather than translated copy (it's a currency string). */}
              <span className="flex-none font-display text-[22px] font-bold text-[#7D6D57] line-through">
                {OUTCOME_BIN_VALUE}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3.5 rounded-2xl bg-terracotta px-5 py-[17px] shadow-[0_12px_28px_rgba(199,87,47,0.24)]">
              <div className="min-w-0">
                <div className="font-display text-[17px] font-semibold text-white">
                  {t('partnersPage.hook.outcomes.rows.3.title')}
                </div>
                <div className="mt-[3px] text-[13.5px] text-[rgba(253,239,230,0.86)]">
                  {t('partnersPage.hook.outcomes.rows.3.note')}
                </div>
              </div>
              <span className="flex-none font-display text-[17px] font-bold text-white">
                {t('partnersPage.hook.outcomes.rows.3.value')}
              </span>
            </div>
          </Reveal>
        </div>

        {calculatorSlot}
      </div>
    </section>
  );
}
