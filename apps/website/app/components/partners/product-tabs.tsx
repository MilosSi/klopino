/**
 * /partneri §04 "Ti odlučuješ šta ide na Klopino." —
 * product + control. Three clickable tab chips (`aria-pressed`, USER-driven,
 * no timer -- unlike the hero/journey sequences) drive ONE live panel
 * mockup instead of three static feature cards.
 *
 * `id="panel"` is the anchor target: the nav's "Kako radi" link and the footer's
 * "Kako radi" link both target `#panel`.
 *
 * There is deliberately no "Primer prikaza" panel-header label: the site
 * carries no "primer" labels anywhere (see hero.tsx), and the i18n copy for
 * `partnersPage.product.panel` has no such key.
 *
 * `price` is the cross-section coupling point ("Cena" is the
 * price selected in the calculator): the page passes the
 * Calculator's live `CalcPrice` selection straight through as this prop.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Reveal } from '../use-reveal';
import {
  EXAMPLE_CODE,
  EXAMPLE_CODE_2,
  EXAMPLE_CUSTOMER,
  EXAMPLE_CUSTOMER_2,
  PANEL_COLLECTED_TIME,
  PANEL_OFFER_BAGS,
  PANEL_OFFER_TIME,
  PANEL_PUBLISHED_COUNT,
  PANEL_TAB_STATS,
  type CalcPrice,
} from '../../config/partners-content';

const TAB_KEYS = ['1', '2', '3'] as const;
const STEP_KEYS = ['1', '2', '3'] as const;

interface PillStyle {
  background: string;
  color: string;
}

/** Row status pill per active tab. Row 1
    (ZLG-4417-equivalent) reaches "collected" on tab 3; row 2 only ever
    reaches "waiting" -- it's the one dashed/still-open reservation in every
    tab where a reservation exists at all. */
function row1Status(activeTab: number): { textKey: string; style: PillStyle } {
  if (activeTab === 0) {
    return {
      textKey: 'statusFree',
      style: { background: 'var(--color-cream-warm)', color: 'var(--color-muted-2)' },
    };
  }
  if (activeTab === 1) {
    return {
      textKey: 'statusReserved',
      style: { background: 'var(--color-warn-bg)', color: 'var(--color-sand-text)' },
    };
  }
  return {
    textKey: 'statusCollected',
    style: { background: 'var(--color-success-bg)', color: 'var(--color-success-text)' },
  };
}

function row2Status(activeTab: number): { textKey: string; style: PillStyle } {
  if (activeTab === 0) {
    return {
      textKey: 'statusFree',
      style: { background: 'var(--color-cream-warm)', color: 'var(--color-muted-2)' },
    };
  }
  return {
    textKey: 'statusWaiting',
    style: { background: 'var(--color-warn-bg)', color: 'var(--color-sand-text)' },
  };
}

export interface ProductTabsProps {
  /** The calculator's live price selection (the "Cena" field shows the
      price selected in the calculator). Rendered directly as
      `${price} RSD` -- a currency string, not translated copy, matching the
      calculator's own price chips and `OUTCOME_BIN_VALUE`. */
  price: CalcPrice;
}

export function ProductTabs({ price }: ProductTabsProps) {
  const { t } = useTranslation('website');
  const [activeTab, setActiveTab] = useState(0);

  const stats = PANEL_TAB_STATS[activeTab];
  const reservedColor = activeTab === 0 ? 'var(--color-muted-3)' : 'var(--color-ink)';
  const collectedColor = activeTab === 2 ? 'var(--color-success-text)' : 'var(--color-muted-3)';
  const row1 = row1Status(activeTab);
  const row2 = row2Status(activeTab);

  return (
    <section id="panel" className="bg-cream">
      <div
        className="mx-auto max-w-[1240px]"
        style={{ padding: 'clamp(54px,6.5vw,96px) clamp(24px,5vw,64px)' }}
      >
        <Reveal as="div" index={0} className="flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-[600px]">
            <div className="font-mono text-xs uppercase tracking-[0.14em] text-muted-2">
              {t('partnersPage.product.eyebrow')}
            </div>
            <h2
              className="mt-3.5 font-display font-semibold"
              style={{
                fontSize: 'clamp(30px,4.2vw,54px)',
                lineHeight: 1.03,
                letterSpacing: '-0.028em',
              }}
            >
              {t('partnersPage.product.title')}
            </h2>
            <p className="mt-4 text-[16.5px] leading-[1.6] text-body-text">
              {t('partnersPage.product.lead')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {TAB_KEYS.map((key, index) => {
              const active = index === activeTab;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveTab(index)}
                  className="flex h-[38px] items-center rounded-full px-4 text-[13.5px] font-semibold transition-colors"
                  style={{
                    background: active ? 'var(--color-ink)' : 'var(--color-white)',
                    color: active ? 'var(--color-cream)' : 'var(--color-body-text)',
                    border: `1px solid ${active ? 'var(--color-ink)' : 'var(--color-border-3)'}`,
                  }}
                >
                  {t(`partnersPage.product.tabs.${key}`)}
                </button>
              );
            })}
          </div>
        </Reveal>

        <Reveal
          as="div"
          index={1}
          className="mt-[clamp(26px,3.4vw,42px)] grid items-start gap-[clamp(16px,2.2vw,24px)]"
          style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,300px), 1fr))' }}
        >
          {/* panel lokala */}
          <div className="min-w-0 overflow-hidden rounded-[22px] border border-border-1 bg-white shadow-card">
            <div className="flex items-center gap-2.5 border-b border-border-2 px-5 py-[15px]">
              <span className="font-display text-[15px] font-bold">
                {t('partnersPage.product.panel.title')}
              </span>
            </div>

            <div className="bg-cream p-5">
              <div
                className="grid gap-2.5"
                style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(96px, 1fr))' }}
              >
                <div className="rounded-[13px] border border-border-2 bg-white px-3.5 py-[13px]">
                  <div className="text-xs text-muted">
                    {t('partnersPage.product.panel.statPublished')}
                  </div>
                  <div className="mt-0.5 font-display text-[22px] font-bold">
                    {PANEL_PUBLISHED_COUNT}
                  </div>
                </div>
                <div className="rounded-[13px] border border-border-2 bg-white px-3.5 py-[13px]">
                  <div className="text-xs text-muted">
                    {t('partnersPage.product.panel.statReserved')}
                  </div>
                  <div
                    data-testid="panel-stat-reserved"
                    className="mt-0.5 font-display text-[22px] font-bold transition-colors duration-500"
                    style={{ color: reservedColor }}
                  >
                    {stats.reserved}
                  </div>
                </div>
                <div className="rounded-[13px] border border-border-2 bg-white px-3.5 py-[13px]">
                  <div className="text-xs text-muted">
                    {t('partnersPage.product.panel.statCollected')}
                  </div>
                  <div
                    data-testid="panel-stat-collected"
                    className="mt-0.5 font-display text-[22px] font-bold transition-colors duration-500"
                    style={{ color: collectedColor }}
                  >
                    {stats.collected}
                  </div>
                </div>
              </div>

              <div className="mt-3 rounded-[15px] border border-border-2 bg-white px-[19px] py-[17px]">
                <div className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-muted-2">
                  {t('partnersPage.product.panel.offerLabel')}
                </div>
                <div
                  className="mt-[13px] grid gap-3"
                  style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(88px, 1fr))' }}
                >
                  <div>
                    <div className="text-xs text-muted">
                      {t('partnersPage.product.panel.offerBags')}
                    </div>
                    <div
                      data-testid="panel-offer-bags"
                      className="mt-0.5 font-display text-[19px] font-semibold"
                    >
                      {PANEL_OFFER_BAGS}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted">
                      {t('partnersPage.product.panel.offerPrice')}
                    </div>
                    <div
                      data-testid="panel-offer-price"
                      className="mt-0.5 font-display text-[19px] font-semibold"
                    >
                      {price} RSD
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted">
                      {t('partnersPage.product.panel.offerWindow')}
                    </div>
                    <div
                      data-testid="panel-offer-window"
                      className="mt-0.5 font-display text-[19px] font-semibold"
                    >
                      {PANEL_OFFER_TIME}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border-2 bg-white px-[15px] py-3">
                  <div className="flex items-center gap-[11px]">
                    <span className="font-mono text-[13.5px] font-bold">{EXAMPLE_CODE}</span>
                    <span className="text-[13.5px] text-muted">{EXAMPLE_CUSTOMER}</span>
                  </div>
                  <span
                    data-testid="panel-row-1-status"
                    className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition-colors duration-500"
                    style={row1.style}
                  >
                    {row1.textKey === 'statusCollected'
                      ? t('partnersPage.product.panel.statusCollected', {
                          time: PANEL_COLLECTED_TIME,
                        })
                      : t(`partnersPage.product.panel.${row1.textKey}`)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border-2 bg-white px-[15px] py-3">
                  <div className="flex items-center gap-[11px]">
                    <span className="font-mono text-[13.5px] font-bold">{EXAMPLE_CODE_2}</span>
                    <span className="text-[13.5px] text-muted">{EXAMPLE_CUSTOMER_2}</span>
                  </div>
                  <span
                    data-testid="panel-row-2-status"
                    className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition-colors duration-500"
                    style={row2.style}
                  >
                    {t(`partnersPage.product.panel.${row2.textKey}`)}
                  </span>
                </div>
                <div
                  className="flex items-center justify-between gap-2.5 rounded-xl px-[15px] py-3"
                  style={{ background: '#FCF8F1', border: '1px dashed var(--color-border-4)' }}
                >
                  <span className="text-[13.5px] text-muted-2">
                    {t('partnersPage.product.panel.emptySlot')}
                  </span>
                  <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-3">
                    {t('partnersPage.product.panel.emptySlotNote')}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* explanation of the active step */}
          <div className="flex min-w-0 flex-col gap-3.5">
            <div
              className="rounded-[20px] border border-border-3 bg-cream-warm px-[26px] py-6"
              style={{ minHeight: 190 }}
            >
              <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-terracotta">
                {t(`partnersPage.product.steps.${STEP_KEYS[activeTab]}.label`)}
              </div>
              <div
                className="mt-2.5 font-display font-semibold"
                style={{ fontSize: 'clamp(21px,2.2vw,27px)', lineHeight: 1.15 }}
              >
                {t(`partnersPage.product.steps.${STEP_KEYS[activeTab]}.title`)}
              </div>
              <p className="mt-2.5 text-[15.5px] leading-[1.58] text-body-text">
                {t(`partnersPage.product.steps.${STEP_KEYS[activeTab]}.body`)}
              </p>
              <div className="mt-4 inline-flex items-center gap-2.5 rounded-full border border-border-3 bg-cream px-[15px] py-[9px] text-[13.5px] font-semibold">
                <span className="h-[7px] w-[7px] flex-none rounded-full bg-terracotta" />
                {t(`partnersPage.product.steps.${STEP_KEYS[activeTab]}.chip`)}
              </div>
            </div>

            <div
              className="grid gap-2.5"
              style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,140px), 1fr))' }}
            >
              <div className="rounded-2xl border border-border-1 bg-white px-[18px] py-4">
                <div className="font-display text-base font-semibold">
                  {t('partnersPage.product.cards.equipment.title')}
                </div>
                <p className="mt-1 text-[13.5px] leading-[1.45] text-muted">
                  {t('partnersPage.product.cards.equipment.body')}
                </p>
              </div>
              <div className="rounded-2xl border border-border-1 bg-white px-[18px] py-4">
                <div className="font-display text-base font-semibold">
                  {t('partnersPage.product.cards.training.title')}
                </div>
                <p className="mt-1 text-[13.5px] leading-[1.45] text-muted">
                  {t('partnersPage.product.cards.training.body')}
                </p>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
