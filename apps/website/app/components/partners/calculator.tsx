/**
 * /partneri §02 calculator — the strongest
 * persuasion device on the page, and the most sensitive claim-wise. `--ink` panel, radius 22px. Left: a REAL range slider (bags/day)
 * with a visible current value and a proper accessible label, plus three
 * REAL toggle-button price chips. Right: the multiplied figure
 * (`bags × DAYS_PER_MONTH × price`), formatted with the ACTIVE locale
 * mapped per CLAUDE.md §2 (sr -> 'sr-RS', en -> 'en-GB', ru -> 'ru-RU'), so a
 * Russian or English visitor sees their own thousands separator).
 *
 * Honesty guardrail: the disclaimer directly beneath
 * the figure is REQUIRED, not decorative -- it says plainly that this is
 * only multiplying the visitor's own numbers, not a sales promise. Do not
 * add any figure the user did not enter (no "average partner earns", no
 * projected uplift).
 *
 * `onPriceChange` is the cross-section coupling point: the
 * page reads the selected price out of this component and feeds it
 * into <ProductTabs price={...}> as the "Aktivna ponuda · Cena" value.
 */
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CALC_DEFAULT_BAGS,
  CALC_DEFAULT_PRICE,
  CALC_MAX,
  CALC_MIN,
  CALC_PRICES,
  DAYS_PER_MONTH,
  type CalcPrice,
} from '../../config/partners-content';
import { DEFAULT_LOCALE, isLocale, type Locale } from '../../config/site';

/** Number formatting locale per active UI language (CLAUDE.md §2: dates and
    numbers are formatted per the active locale -- sr-RS/en-GB/ru-RU). Not
    exported: this mapping is specific to the calculator's `toLocaleString`
    call, not a general-purpose date/number utility other components need
    yet (YAGNI). */
const NUMBER_LOCALE: Record<Locale, string> = {
  sr: 'sr-RS',
  en: 'en-GB',
  ru: 'ru-RU',
};

/** `i18n.language` is a plain `string` (any BCP-47 tag the browser/i18next
    hands back), not narrowed to `Locale` -- `isLocale` is the same type
    guard `assertLocaleParam`/`localePath` use elsewhere (`config/site.ts`),
    so the lookup below is a typed narrowing, not an `as Locale` cast. */
function numberLocaleFor(language: string): string {
  return NUMBER_LOCALE[isLocale(language) ? language : DEFAULT_LOCALE];
}

export interface CalculatorProps {
  /** Fires with the newly selected price whenever a price chip is clicked
      (not on mount) -- the page wires this to the product-tabs panel's
      "Cena" field. */
  onPriceChange?: (price: CalcPrice) => void;
}

export function Calculator({ onPriceChange }: CalculatorProps) {
  const { t, i18n } = useTranslation('website');
  const [bags, setBags] = useState<number>(CALC_DEFAULT_BAGS);
  const [price, setPrice] = useState<CalcPrice>(CALC_DEFAULT_PRICE);
  const bagsLabelId = useId();

  const monthlyBags = bags * DAYS_PER_MONTH;
  const monthlyTotal = monthlyBags * price;
  const formattedTotal = monthlyTotal.toLocaleString(numberLocaleFor(i18n.language));

  function handlePriceChange(next: CalcPrice) {
    setPrice(next);
    onPriceChange?.(next);
  }

  return (
    <div
      className="mt-[clamp(18px,2.4vw,28px)] rounded-[22px] bg-ink text-dark-heading"
      style={{ padding: 'clamp(22px,3vw,34px)' }}
    >
      <div
        className="grid items-center gap-[clamp(24px,4vw,52px)]"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,300px), 1fr))' }}
      >
        <div>
          <div className="font-mono text-[10.5px] uppercase tracking-[0.11em] text-amber">
            {t('partnersPage.hook.calculator.title')}
          </div>
          <div
            className="mt-2.5 font-display font-semibold"
            style={{ fontSize: 'clamp(21px,2.3vw,29px)', lineHeight: 1.15 }}
          >
            {t('partnersPage.hook.calculator.question')}
          </div>

          <div className="mt-[22px]">
            <div className="flex items-baseline justify-between gap-3">
              <span id={bagsLabelId} className="text-sm text-[#a89a8b]">
                {t('partnersPage.hook.calculator.bagsLabel')}
              </span>
              <span
                className="font-display text-2xl font-bold"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {bags}
              </span>
            </div>
            {/* Real range input (not a fake styled div). Thumb/track
                styling lives in app.css (`.calc-range` block, scoped to this
                component -- WebKit/Moz pseudo-elements can't be reached from
                Tailwind arbitrary classes). `aria-valuetext` reads the unit
                out loud ("4 kese") instead of the bare number a screen
                reader would otherwise announce -- `bagsValueText` carries
                sr/ru's full one/few/other plural forms (see i18n JSON). */}
            <input
              type="range"
              className="calc-range mt-2.5 w-full"
              min={CALC_MIN}
              max={CALC_MAX}
              step={1}
              value={bags}
              aria-labelledby={bagsLabelId}
              aria-valuetext={t('partnersPage.hook.calculator.bagsValueText', { count: bags })}
              onChange={(event) => setBags(Number(event.target.value))}
            />
          </div>

          <div className="mt-4">
            <div className="text-sm text-[#a89a8b]">
              {t('partnersPage.hook.calculator.priceLabel')}
            </div>
            <div className="mt-[9px] flex flex-wrap gap-2">
              {CALC_PRICES.map((chipPrice) => {
                const active = chipPrice === price;
                return (
                  <button
                    key={chipPrice}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handlePriceChange(chipPrice)}
                    className="flex h-[38px] items-center rounded-full px-[15px] text-sm font-semibold transition-colors"
                    style={{
                      background: active ? 'var(--color-amber)' : 'var(--color-ink-panel)',
                      color: active ? 'var(--color-ink)' : '#c4b6a5',
                      border: `1px solid ${active ? 'var(--color-amber)' : '#392e26'}`,
                    }}
                  >
                    {chipPrice} RSD
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div>
          <div
            className="rounded-[18px]"
            style={{
              background: 'var(--color-ink-panel)',
              border: '1px solid #392e26',
              padding: '22px 24px',
            }}
          >
            <div className="font-mono text-[10.5px] uppercase tracking-[0.11em] text-[#8d8071]">
              {t('partnersPage.hook.calculator.figureLabel')}
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span
                data-testid="calc-figure"
                className="font-display font-bold text-amber"
                style={{
                  fontSize: 'clamp(38px,5vw,60px)',
                  lineHeight: 1,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formattedTotal}
              </span>
              <span className="font-display text-[19px] font-semibold text-[#a89a8b]">RSD</span>
            </div>
            <div className="mt-1.5 text-[14.5px] text-[#a89a8b]">
              {t('partnersPage.hook.calculator.figureNote')}
            </div>

            <div className="my-[18px] h-px" style={{ background: '#392e26' }} />

            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-[#8d8071]">{t('partnersPage.hook.calculator.rowBags')}</span>
              <span data-testid="calc-row-bags" className="font-mono text-dark-heading">
                {monthlyBags}
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-3 text-sm">
              <span className="text-[#8d8071]">{t('partnersPage.hook.calculator.rowPeople')}</span>
              <span data-testid="calc-row-people" className="font-mono text-dark-heading">
                {t('partnersPage.hook.calculator.rowPeopleValue', { count: monthlyBags })}
              </span>
            </div>
          </div>
          <div className="mt-3 text-[12.5px] leading-[1.5] text-[#8d8071]">
            {t('partnersPage.hook.calculator.disclaimer')}
          </div>
        </div>
      </div>
    </div>
  );
}
