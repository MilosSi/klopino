// Locale-neutral example data for the homepage.
// Everything here is identical in all three languages: times, codes, prices,
// coordinates, timer intervals and the fictional example names. Translatable
// copy lives in the i18n files under `homepage.*` and interpolates these
// values (e.g. `{{code}}`, `{{price}}`, `{{window}}`).

/** One station of the "Put jedne kese" story stage. */
export interface StoryStation {
  /** Horizontal position on the 960px stage, in percent. */
  leftPct: number;
  /** Vertical position on the 330px stage, in percent. */
  topPct: number;
  /** Example wall-clock time shown with the station label. */
  time: string;
  /**
   * Which side of the dot the label sits on. The travelling bag is offset to
   * the opposite side so it never covers the text.
   */
  labelSide: 'above' | 'below';
}

/**
 * The six story stations — positions sit on the curve's peaks and troughs.
 * NOTE: i18n `homepage.story.steps` keys are 1-based — add 1 to the array
 * index (station `STORY_STATIONS[i]` pairs with `steps.${i + 1}.*`; the
 * dot label and the panel title both come from `steps.${i + 1}.title`).
 */
export const STORY_STATIONS: readonly StoryStation[] = [
  { leftPct: 6, topPct: 78.1, time: '17:40', labelSide: 'below' },
  { leftPct: 24, topPct: 34.4, time: '17:52', labelSide: 'above' },
  { leftPct: 42, topPct: 73.4, time: '18:06', labelSide: 'below' },
  { leftPct: 60, topPct: 31.3, time: '18:07', labelSide: 'above' },
  { leftPct: 77, topPct: 70.3, time: '19:38', labelSide: 'below' },
  { leftPct: 93, topPct: 32.8, time: '20:31', labelSide: 'above' },
];

/** SVG path (viewBox 0 0 1000 320) the travelling bag follows. */
export const STORY_PATH =
  'M60,250 C150,250 150,110 240,110 C330,110 330,235 420,235 C510,235 510,100 600,100 C685,100 685,225 770,225 C855,225 845,105 930,105';

/** Story autoplay: advance every 2.6s, wrap 6 -> 1, pause on hover. */
export const STORY_AUTOPLAY_MS = 2600;

/** Morphing restaurant widget: advance every 2.2s, wrap 3 -> 1. */
export const MORPH_INTERVAL_MS = 2200;

/** Ticker marquee duration in seconds (design allows 20-120). */
export const TICKER_SPEED_S = 46;

/** Show/hide the ticker band. */
export const SHOW_TICKER = true;

// ── Example reservation data (fictional, labelled "primer" in the UI) ──────

/**
 * Reservation code shown in the app mockup, story chip and panel row 1.
 * Matches the API's real 4-digit zero-padded pickup code format
 * (`generateCode()` in `apps/api/src/reservation/create.ts`).
 * NOTE: `homepage.story.steps.4` intentionally has NO `chipValue` key in any
 * locale (a raw Latin code value would fail the ru Cyrillic gate) —
 * components must render EXAMPLE_CODE directly for step 4's chip value.
 */
export const EXAMPLE_CODE = '0348';
/** Second reservation code — merchant panel row 2. */
export const EXAMPLE_CODE_2 = '0517';
/** Price of one example bag (whole number + RSD, per the tone rules). */
export const EXAMPLE_PRICE = '390 RSD';
/** Numeric part of the price, for mockups that render the unit separately. */
export const EXAMPLE_PRICE_AMOUNT = '390';
/** "Danas na kasi" total in the merchant panel (2 x 390) — numeric part only, the unit renders separately. */
export const EXAMPLE_TOTAL_AMOUNT = '780';

/** Fictional venue names — kept identical in every locale on purpose. */
export const EXAMPLE_VENUE_NAME = 'Pekara Klopino';
/** Fictional customers in the morph widget and merchant panel rows. */
export const EXAMPLE_CUSTOMER = 'Miloš P.';
export const EXAMPLE_CUSTOMER_2 = 'Jelena M.';

/** Pickup window shown on offer cards, the reservation screen and the panel. */
export const EXAMPLE_PICKUP_WINDOW = '19:30–20:30';
/** Start of the pickup window (morph widget state 2). */
export const EXAMPLE_PICKUP_START = '19:30';
/** When the example bag was published (morph widget state 2). */
export const EXAMPLE_PUBLISH_TIME = '17:52';
/** When the example bag was collected ("Preuzeto" status pill). */
export const EXAMPLE_COLLECTED_TIME = '19:38';
/** Timestamp on the end-of-shift receipt card. */
export const EXAMPLE_RECEIPT_TIME = '21:04';

/** Distance to the example bag, in metres (unit lives in i18n: m / м). */
export const EXAMPLE_DISTANCE = '400';
/** Pieces left in the display at 17:40 — also the receipt total. */
export const EXAMPLE_ITEM_COUNT = '24';
/** Quantity column of the receipt card, one entry per receipt item. */
export const RECEIPT_QUANTITIES: readonly string[] = ['×6', '×4', '×9', '×5'];

/** Merchant panel stat values. */
export const EXAMPLE_PUBLISHED_COUNT = '3';
export const EXAMPLE_RESERVED_COUNT = '2';

/** Footer copyright line — brand + year, identical in every locale. */
export const COPYRIGHT = '© 2026 Klopino';
