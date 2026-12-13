// Locale-neutral example data and interaction constants for the /partneri page.
// Everything here is identical in
// all three languages: times, codes, counts, prices and timer intervals.
// Translatable copy lives under `partnersPage.*` in the i18n files and
// interpolates these values (e.g. `{{count}}`, `{{time}}`).

// Fictional reservation identities shared with the homepage mockups: the panel
// rows reuse the homepage's example pickup codes (real 4-digit zero-padded
// format, O5) and the same fictional customers.
export {
  COPYRIGHT,
  EXAMPLE_CODE,
  EXAMPLE_CODE_2,
  EXAMPLE_CUSTOMER,
  EXAMPLE_CUSTOMER_2,
} from './home-content';

// ── Calculator (section 02 — the honesty-guarded multiplication) ───────────

/** Slider lower bound: bags left over per day. */
export const CALC_MIN = 1;
/** Slider upper bound: bags left over per day. */
export const CALC_MAX = 15;
/** Slider default value. */
export const CALC_DEFAULT_BAGS = 4;
/** The monthly figure multiplies the daily bag count by this. */
export const DAYS_PER_MONTH = 30;
/** Selectable example bag prices (integers; chips render as `${price} RSD`). */
export const CALC_PRICES = [300, 400, 550] as const;
export type CalcPrice = (typeof CALC_PRICES)[number];
/** Price chip selected on load. */
export const CALC_DEFAULT_PRICE: CalcPrice = 400;

// ── Sequence timers (auto-advancing visuals) ───────────────────────────────

/** Hero value chain: advance every 2.2s, cells 1→4, wrap. */
export const CHAIN_INTERVAL_MS = 2200;
/** Guest journey: advance every 1.4s, cards 01→05, wrap. */
export const JOURNEY_INTERVAL_MS = 1400;

// ── Hero photo card overlay ────────────────────────────────────────────────

/** Example end-of-shift time on the hero photo overlay. */
export const HERO_PHOTO_TIME = '21:04';
/** Pieces left in the display at end of shift (photo overlay title + chain cell 1). */
export const HERO_ITEM_COUNT = '24';

// ── Panel mockup example numbers (section 04, driven by the tabs) ──────────

// NOTE: the offer's "Cena" value is deliberately NOT a constant here — it
// mirrors the calculator's live price selection (cross-section coupling:
// the selected CalcPrice rendered as `${price} RSD`).
/** Bags in the example active offer (chain cell 2 + panel "Kese" field). */
export const PANEL_OFFER_BAGS = '3';
/** Pickup window start shown in the active offer ("Termin"). */
export const PANEL_OFFER_TIME = '19:30';
/** When example reservation 1 was collected (tab 03 status pill). */
export const PANEL_COLLECTED_TIME = '19:38';
/** "Objavljeno" stat — constant across all three tabs. */
export const PANEL_PUBLISHED_COUNT = '3';
/** Per-tab "Rezervisano"/"Preuzeto" counters (index = active tab 0..2). */
export const PANEL_TAB_STATS: readonly { reserved: string; collected: string }[] = [
  { reserved: '0', collected: '0' },
  { reserved: '2', collected: '0' },
  { reserved: '2', collected: '1' },
];

// ── Three-outcomes stack (section 02) ──────────────────────────────────────

// NOTE: outcomes row 2 has NO `value` i18n key by design — its 0 RSD is this
// constant, rendered struck-through. A generic 1..3 loop over
// `hook.outcomes.rows.*.value` must special-case row 2 or it leaks a raw key.
/** Struck-through value of the "binned" row — currency strings stay out of i18n JSON. */
export const OUTCOME_BIN_VALUE = '0 RSD';

// ── Form placeholders (realistic Serbian examples) ─────────────────────────
// Deliberately locale-invariant, like the homepage's fictional names: the
// market is Belgrade, so Latin-script Serbian examples are correct in every
// locale (and Latin-only values cannot live in ru.json — Cyrillic gate).
// The fictional example domain is unrelated to the real contact address in
// `site.ts` (`CONTACT_EMAIL`).

export const FORM_PLACEHOLDER_VENUE_NAME = 'Pekara Ogled';
export const FORM_PLACEHOLDER_CONTACT_NAME = 'Ana Anić';
export const FORM_PLACEHOLDER_EMAIL = 'ana@example.com';
export const FORM_PLACEHOLDER_PHONE = '06x xxx xxxx';
export const FORM_PLACEHOLDER_ADDRESS = 'Cara Dušana 12, Beograd';
