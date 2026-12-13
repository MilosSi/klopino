import type {
  BagCategory,
  BagCategoryLimitResponse,
  OfferTemplateCreateRequest,
  OfferTemplateResponse,
  PublishMode,
} from '@so/contracts';
import { BAG_CATEGORIES, offerTemplateCreateRequestSchema } from '@so/contracts';

/**
 * Which template a venue actually publishes from — the UI mirror of the domain
 * `resolveEffectiveTemplate` rule, exposed as a label instead of a
 * template: the chain default while `usesChainDefault` is on; the venue's own
 * override once it opts out; and the defensive fallback (opted out, no
 * override) which still publishes the chain default and deserves a warning.
 */
export type OfferSource = 'CHAIN' | 'OWN' | 'CHAIN_FALLBACK';

export function offerSource(usesChainDefault: boolean, hasOverride: boolean): OfferSource {
  if (usesChainDefault) return 'CHAIN';
  return hasOverride ? 'OWN' : 'CHAIN_FALLBACK';
}

/** The venue-templates read returns the override + the chain default together. */
export function splitTemplates(rows: readonly OfferTemplateResponse[]): {
  chainDefault: OfferTemplateResponse | null;
  override: OfferTemplateResponse | null;
} {
  return {
    chainDefault: rows.find((row) => row.chainId !== null) ?? null,
    override: rows.find((row) => row.venueId !== null) ?? null,
  };
}

/** ISO weekdays (1=Mon..7=Sun) as locale short names, Monday-first. 2024-01-01 is a Monday. */
export function formatDaysShort(daysOfWeek: readonly number[], locale: string): string {
  const short = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  return [...daysOfWeek]
    .sort((a, b) => a - b)
    .map((day) => short.format(new Date(Date.UTC(2024, 0, day))))
    .join(', ');
}

/** One per-category slot of the wizard — numeric fields as raw strings until submit. */
export interface LineDraft {
  readonly enabled: boolean;
  readonly bagCount: string;
  readonly price: string;
}

/** Wizard form state: three fixed category slots. */
export interface TemplateDraft {
  readonly daysOfWeek: readonly number[];
  readonly lines: Readonly<Record<BagCategory, LineDraft>>;
  readonly windowStartLocal: string;
  readonly windowEndLocal: string;
  readonly publishTimeLocal: string;
  readonly publishMode: PublishMode;
}

const DISABLED_SLOT: LineDraft = { enabled: false, bagCount: '', price: '' };

/**
 * Prefill the wizard draft from an existing template row (edit / create-own
 * from the chain default), or the MVP defaults for a brand-new template
 * (STANDARD 3/400, the other slots off).
 */
export function draftFrom(template: OfferTemplateResponse | null): TemplateDraft {
  const slots: Record<BagCategory, LineDraft> = {
    STANDARD: DISABLED_SLOT,
    PREMIUM: DISABLED_SLOT,
    GURMAN: DISABLED_SLOT,
  };
  if (template === null) {
    slots.STANDARD = { enabled: true, bagCount: '3', price: '400' };
  } else {
    for (const line of template.lines) {
      slots[line.category] = {
        enabled: true,
        bagCount: String(line.bagCount),
        price: String(line.price),
      };
    }
  }
  return {
    daysOfWeek: template?.daysOfWeek ?? [1, 2, 3, 4, 5],
    lines: slots,
    windowStartLocal: template?.windowStartLocal ?? '19:30',
    windowEndLocal: template?.windowEndLocal ?? '20:30',
    publishTimeLocal: template?.publishTimeLocal ?? '10:00',
    publishMode: template?.publishMode ?? 'AUTO',
  };
}

export interface LineDraftErrors {
  bagCount?: string;
  price?: string;
}

export interface TemplateDraftErrors {
  daysOfWeek?: string;
  windowEndLocal?: string;
  publishTimeLocal?: string;
  /** No slot enabled at all — the template would sell nothing. */
  linesEmpty?: string;
  /** Per-category slot errors (only for enabled slots). */
  lines?: Partial<Record<BagCategory, LineDraftErrors>>;
}

const HEAD_ERROR_KEYS = {
  daysOfWeek: 'ponuda.err.days',
  windowEndLocal: 'ponuda.err.window',
  publishTimeLocal: 'ponuda.err.publishTime',
} as const;

function toInt(raw: string): number {
  // Number('') is 0 and Number('3.5') is 3.5 — both must FAIL the int schema,
  // so parse strictly instead of coercing.
  return /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN;
}

function setLineError(
  errors: TemplateDraftErrors,
  category: BagCategory,
  field: keyof LineDraftErrors,
  key: string,
): void {
  const lines = errors.lines ?? {};
  lines[category] = { ...(lines[category] ?? {}), [field]: key };
  errors.lines = lines;
}

/**
 * Validate the wizard draft through the SAME contracts schema the API enforces
 * and map issues to per-field i18n keys; slot errors land under
 * `errors.lines[category]`. The ONE rule re-implemented client-side is the
 * per-category price range: the schema cannot know the platform limits (they
 * are DB data served by GET /bag-categories), so the caller passes them in —
 * the API's 422 stays the backstop. The built request carries the per-category
 * `lines` — the template's only sellable shape.
 */
export function validateTemplateDraft(
  draft: TemplateDraft,
  limits: readonly BagCategoryLimitResponse[],
): {
  request: OfferTemplateCreateRequest | null;
  errors: TemplateDraftErrors;
} {
  // Iterating BAG_CATEGORIES keeps the request ladder-ordered by construction.
  const enabled = BAG_CATEGORIES.filter((category) => draft.lines[category].enabled);
  const lineCandidates = enabled.map((category) => ({
    category,
    bagCount: toInt(draft.lines[category].bagCount),
    price: toInt(draft.lines[category].price),
  }));
  const candidate = {
    daysOfWeek: [...draft.daysOfWeek],
    lines: lineCandidates,
    windowStartLocal: draft.windowStartLocal,
    windowEndLocal: draft.windowEndLocal,
    publishTimeLocal: draft.publishTimeLocal,
    publishMode: draft.publishMode,
  };
  const parsed = offerTemplateCreateRequestSchema.safeParse(candidate);
  const errors: TemplateDraftErrors = {};

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [head, index, lineField] = issue.path;
      if (head === 'lines') {
        if (typeof index === 'number') {
          const category = enabled[index];
          if (category && (lineField === 'bagCount' || lineField === 'price')) {
            setLineError(errors, category, lineField, `ponuda.err.${lineField}`);
          }
        } else {
          // The min(1) floor: zero enabled slots.
          errors.linesEmpty = 'ponuda.err.lines';
        }
        continue;
      }
      // The window-order refine anchors on windowEndLocal; a bad HH:MM on
      // either window field also lands there so the message sits under the
      // pair. The publish-before-window refine anchors on publishTimeLocal.
      const key =
        head === 'windowStartLocal' || head === 'windowEndLocal' || head === undefined
          ? 'windowEndLocal'
          : head;
      if (key === 'daysOfWeek' || key === 'windowEndLocal' || key === 'publishTimeLocal') {
        errors[key] = HEAD_ERROR_KEYS[key];
      }
    }
  }

  // Client-side range check (see the docblock): only for slots whose price
  // already parses as a positive int — schema errors take precedence.
  for (const line of lineCandidates) {
    if (!Number.isInteger(line.price) || line.price <= 0) continue;
    const limit = limits.find((row) => row.category === line.category);
    if (limit && (line.price < limit.minPrice || line.price > limit.maxPrice)) {
      setLineError(errors, line.category, 'price', 'ponuda.err.priceRange');
    }
  }

  if (!parsed.success || errors.lines !== undefined) {
    return { request: null, errors };
  }
  return { request: parsed.data, errors: {} };
}
