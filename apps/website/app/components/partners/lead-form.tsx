/**
 * /partneri §08 form — the page's conversion point.
 * A real POST to the API's public partner-lead endpoint, not a `mailto:`
 * link (O6). White card, radius 22px, `shadow-form`.
 *
 * Fields: 6 in a responsive grid (venue name, contact
 * name, email, phone, venue type select, venue count), then address
 * full-width, then an optional 3-row message textarea, then a hidden
 * honeypot (`website`) real bots fill in and humans never see, then the
 * submit button.
 *
 * Validation is manual JS (the form carries `noValidate`) so error copy
 * matches the page's voice instead of a browser tooltip (a required-field and an
 * email-format message). `partnerLeadInputSchema`
 * (from `@so/contracts` -- this page's one sanctioned `@so/*` import, see
 * `config/api.ts`) is still the single source of truth for the actual
 * payload shape: it runs client-side right before the fetch, so a validation
 * rule added to the schema later (e.g. a tighter max length) is enforced
 * here too without this file needing to know the rule itself. Since the two
 * manual checks below (required, email format) already cover the schema's
 * most common failure modes, a schema-parse failure that slips past them
 * (e.g. a field over its max length) falls back to the generic "required"
 * banner rather than surfacing a raw Zod error -- there is no more specific
 * i18n message for that case, and the raw error must never reach the UI.
 *
 * Robustness/a11y: `handleSubmit` guards on `submitting`
 * synchronously, in addition to the submit button's `disabled` attribute --
 * the button only stops a mouse/keyboard click on itself, but pressing Enter
 * in a text field submits the form directly regardless of the button's
 * state, so the disabled attribute alone is not a complete double-submit
 * guard. The error banner (`role="alert"`) and the success title both take
 * programmatic focus when they appear, since both states replace the
 * form's visible content in place with no navigation -- without a focus
 * move, a screen-reader user gets no signal that anything changed. While a
 * submission is in flight the button label switches to `submitting` copy
 * and sets `aria-busy`, so the pending state is announced, not just visual.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PARTNER_LEAD_VENUE_TYPES,
  partnerLeadInputSchema,
  type PartnerLeadVenueType,
} from '@so/contracts';
import { apiUrl } from '../../config/api';
import {
  FORM_PLACEHOLDER_ADDRESS,
  FORM_PLACEHOLDER_CONTACT_NAME,
  FORM_PLACEHOLDER_EMAIL,
  FORM_PLACEHOLDER_PHONE,
  FORM_PLACEHOLDER_VENUE_NAME,
} from '../../config/partners-content';

/** Email check -- deliberately not a stricter RFC regex:
    the page's own validation must match this exact pattern, not "any regex
    that looks like an email". */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const DEFAULT_VENUE_TYPE: PartnerLeadVenueType = PARTNER_LEAD_VENUE_TYPES[0];

type FormError = 'required' | 'email' | 'network';

const INPUT_CLASS =
  'h-[46px] rounded-[11px] border border-border-3 bg-white px-3.5 text-[15px] text-ink transition-colors focus:border-terracotta focus:outline-none';

function RequiredMark() {
  return <span className="text-terracotta">*</span>;
}

interface EmptyState {
  venueName: string;
  contactName: string;
  email: string;
  phone: string;
  venueType: PartnerLeadVenueType;
  /**
   * Kept as the raw string the `<input type="number">` shows, not a
   * `number` -- a controlled numeric input that coerces on every keystroke
   * has nowhere to represent "the user just cleared the field" other than
   * `0` (`Number('') === 0`, not `NaN`), which then visibly flashes "0" in
   * a field that isn't even marked required. Coerced to a real number (with
   * an empty/non-positive/non-finite value defaulting to 1, the schema's
   * own default) only at submit time, in `handleSubmit` -- see
   * `resolveVenueCount`.
   */
  venueCount: string;
  address: string;
  message: string;
  /** Honeypot -- real visitors never see or fill this field. */
  website: string;
}

function blankState(): EmptyState {
  return {
    venueName: '',
    contactName: '',
    email: '',
    phone: '',
    venueType: DEFAULT_VENUE_TYPE,
    venueCount: '1',
    address: '',
    message: '',
    website: '',
  };
}

/** Coerces the venue-count input's raw string to the positive integer the
    schema expects, defaulting to 1 (same default the schema itself uses)
    for anything empty, non-finite, or less than 1 -- covers a cleared
    field, a stray minus sign, or a decimal typed mid-edit. */
function resolveVenueCount(raw: string): number {
  const value = Number(raw);
  return Number.isFinite(value) && value >= 1 ? Math.trunc(value) : 1;
}

function CheckIcon() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 12.5l5 5L20 6.5" />
    </svg>
  );
}

export function LeadForm() {
  const { t } = useTranslation('website');
  const [fields, setFields] = useState<EmptyState>(blankState);
  const [error, setError] = useState<FormError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const formTitleId = useId();
  const errorRef = useRef<HTMLDivElement>(null);
  const successTitleRef = useRef<HTMLDivElement>(null);

  // Focus-management for assistive tech (both states replace the form's
  // visible content in place, with no navigation -- a screen-reader user
  // gets no other signal that anything changed unless focus moves there).
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  useEffect(() => {
    if (sentTo) successTitleRef.current?.focus();
  }, [sentTo]);

  function field<K extends keyof EmptyState>(key: K) {
    return (value: EmptyState[K]) => setFields((current) => ({ ...current, [key]: value }));
  }

  function reset() {
    setFields(blankState());
    setError(null);
    setSentTo(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Synchronous re-entrancy guard: the submit button's `disabled` attribute
    // covers a mouse/keyboard click on the button itself, but a form can also
    // be submitted by pressing Enter in a text field, which fires this same
    // handler regardless of the button's disabled state. Checking `submitting`
    // here (rather than relying solely on the disabled attribute) makes a
    // double-fire submit a no-op instead of a second in-flight request.
    if (submitting) return;

    const venueName = fields.venueName.trim();
    const contactName = fields.contactName.trim();
    const email = fields.email.trim();
    const phone = fields.phone.trim();
    const address = fields.address.trim();

    if (!venueName || !contactName || !email || !phone || !address) {
      setError('required');
      return;
    }
    if (!EMAIL_PATTERN.test(email)) {
      setError('email');
      return;
    }

    const message = fields.message.trim();
    const parsed = partnerLeadInputSchema.safeParse({
      venueName,
      contactName,
      email,
      phone,
      venueType: fields.venueType,
      venueCount: resolveVenueCount(fields.venueCount),
      address,
      message: message === '' ? undefined : message,
      website: fields.website,
    });
    if (!parsed.success) {
      // No i18n message covers individual schema rules (e.g. max length) --
      // the two checks above already handle the messages that exist, so anything else
      // falls back to the same required-fields banner rather than leaking a raw Zod error.
      setError('required');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const response = await fetch(`${apiUrl()}/public/partner-lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      if (!response.ok) {
        setError('network');
        return;
      }
      setSentTo(parsed.data.email);
    } catch {
      setError('network');
    } finally {
      setSubmitting(false);
    }
  }

  if (sentTo) {
    return (
      <div
        className="rounded-[22px] bg-cream shadow-form"
        style={{ padding: 'clamp(22px,2.6vw,30px)' }}
      >
        <div className="flex flex-col items-center px-2.5 pb-[30px] pt-[34px] text-center">
          <span className="flex h-[58px] w-[58px] items-center justify-center rounded-full bg-success-bg text-success-text">
            <CheckIcon />
          </span>
          <div
            ref={successTitleRef}
            tabIndex={-1}
            className="mt-[18px] font-display text-[23px] font-semibold text-ink outline-none"
          >
            {t('partnersPage.apply.form.success.title')}
          </div>
          <p className="mt-2.5 max-w-[320px] text-[15.5px] leading-[1.55] text-body-text">
            {t('partnersPage.apply.form.success.bodyBefore')}{' '}
            <strong className="font-semibold text-ink">{sentTo}</strong>{' '}
            {t('partnersPage.apply.form.success.bodyAfter')}
          </p>
          <button
            type="button"
            onClick={reset}
            className="mt-[22px] cursor-pointer text-[14.5px] font-semibold text-terracotta underline underline-offset-[3px]"
          >
            {t('partnersPage.apply.form.success.reset')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="rounded-[22px] bg-cream shadow-form"
      style={{ padding: 'clamp(22px,2.6vw,30px)' }}
    >
      <form noValidate onSubmit={(event) => void handleSubmit(event)} aria-labelledby={formTitleId}>
        <div id={formTitleId} className="font-display text-xl font-semibold text-ink">
          {t('partnersPage.apply.form.title')}
        </div>
        <div className="mt-[5px] text-sm text-muted">
          {t('partnersPage.apply.form.requiredBefore')} <RequiredMark />{' '}
          {t('partnersPage.apply.form.requiredAfter')}
        </div>

        <div
          className="mt-5 grid gap-3.5"
          style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,180px), 1fr))' }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-[13.5px] font-semibold text-ink">
              {t('partnersPage.apply.form.fields.venueName.label')} <RequiredMark />
            </span>
            <input
              type="text"
              required
              placeholder={FORM_PLACEHOLDER_VENUE_NAME}
              value={fields.venueName}
              onChange={(event) => field('venueName')(event.target.value)}
              className={INPUT_CLASS}
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[13.5px] font-semibold text-ink">
              {t('partnersPage.apply.form.fields.contactName.label')} <RequiredMark />
            </span>
            <input
              type="text"
              required
              placeholder={FORM_PLACEHOLDER_CONTACT_NAME}
              value={fields.contactName}
              onChange={(event) => field('contactName')(event.target.value)}
              className={INPUT_CLASS}
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[13.5px] font-semibold text-ink">
              {t('partnersPage.apply.form.fields.email.label')} <RequiredMark />
            </span>
            <input
              type="email"
              required
              placeholder={FORM_PLACEHOLDER_EMAIL}
              value={fields.email}
              onChange={(event) => field('email')(event.target.value)}
              className={INPUT_CLASS}
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[13.5px] font-semibold text-ink">
              {t('partnersPage.apply.form.fields.phone.label')} <RequiredMark />
            </span>
            <input
              type="tel"
              required
              placeholder={FORM_PLACEHOLDER_PHONE}
              value={fields.phone}
              onChange={(event) => field('phone')(event.target.value)}
              className={INPUT_CLASS}
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[13.5px] font-semibold text-ink">
              {t('partnersPage.apply.form.fields.venueType.label')} <RequiredMark />
            </span>
            <select
              required
              value={fields.venueType}
              onChange={(event) => field('venueType')(event.target.value as PartnerLeadVenueType)}
              className={INPUT_CLASS}
            >
              {PARTNER_LEAD_VENUE_TYPES.map((option) => (
                <option key={option} value={option}>
                  {t(`partnersPage.apply.form.fields.venueType.options.${option}`)}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[13.5px] font-semibold text-ink">
              {t('partnersPage.apply.form.fields.venueCount.label')}
            </span>
            <input
              type="number"
              min={1}
              value={fields.venueCount}
              onChange={(event) => field('venueCount')(event.target.value)}
              className={INPUT_CLASS}
            />
          </label>
        </div>

        <label className="mt-3.5 flex flex-col gap-1.5">
          <span className="text-[13.5px] font-semibold text-ink">
            {t('partnersPage.apply.form.fields.address.label')} <RequiredMark />
          </span>
          <input
            type="text"
            required
            placeholder={FORM_PLACEHOLDER_ADDRESS}
            value={fields.address}
            onChange={(event) => field('address')(event.target.value)}
            className={INPUT_CLASS}
          />
        </label>

        <label className="mt-3.5 flex flex-col gap-1.5">
          <span className="text-[13.5px] font-semibold text-ink">
            {t('partnersPage.apply.form.fields.message.label')}
          </span>
          <textarea
            rows={3}
            placeholder={t('partnersPage.apply.form.fields.message.placeholder')}
            value={fields.message}
            onChange={(event) => field('message')(event.target.value)}
            className="resize-y rounded-[11px] border border-border-3 bg-white px-3.5 py-3 text-[15px] leading-[1.5] text-ink transition-colors focus:border-terracotta focus:outline-none"
          />
        </label>

        {/* Honeypot: named to
            attract bots ("website"), visually hidden but NOT display:none
            (a hidden field a screen reader/bot never even parses defeats the
            purpose -- it must be reachable by an automated filler, just
            invisible and unreachable by keyboard for a real person).
            `sr-only` is Tailwind's standard visually-hidden utility. The
            server (not this form) is what silently drops a filled
            submission -- see `apps/api/src/partner-lead`. */}
        <input
          type="text"
          name="website"
          value={fields.website}
          onChange={(event) => field('website')(event.target.value)}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          className="sr-only"
        />

        {error ? (
          <div
            ref={errorRef}
            role="alert"
            tabIndex={-1}
            className="mt-3.5 rounded-[11px] border border-error-br bg-error-bg px-[15px] py-3 text-sm text-error-text outline-none"
          >
            {t(`partnersPage.apply.form.errors.${error}`)}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          aria-busy={submitting}
          className="mt-[18px] h-[52px] w-full rounded-full bg-terracotta text-base font-bold text-white transition-colors hover:bg-terracotta-dark disabled:opacity-70"
        >
          {submitting
            ? t('partnersPage.apply.form.submitting')
            : t('partnersPage.apply.form.submit')}
        </button>

        <div className="mt-3.5 text-center text-[13px] leading-[1.5] text-muted-2">
          {t('partnersPage.apply.form.finePrint')}
        </div>
      </form>
    </div>
  );
}
