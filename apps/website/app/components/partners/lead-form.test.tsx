import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import sr from '../../i18n/locales/sr.json';
import en from '../../i18n/locales/en.json';
import ru from '../../i18n/locales/ru.json';
import {
  FORM_PLACEHOLDER_ADDRESS,
  FORM_PLACEHOLDER_CONTACT_NAME,
  FORM_PLACEHOLDER_EMAIL,
  FORM_PLACEHOLDER_VENUE_NAME,
} from '../../config/partners-content';
import { LeadForm } from './lead-form';

const LOCALE_COPY = { sr, en, ru } as const;

const RAW_KEY_PATTERN = /\bpartnersPage\.[a-zA-Z]/;

function renderForm() {
  return render(
    <I18nextProvider i18n={i18n}>
      <LeadForm />
    </I18nextProvider>,
  );
}

/** Fills every required field with valid values -- the happy-path baseline
    the individual validation tests each deviate from by one field. */
function fillRequiredFields() {
  fireEvent.change(
    screen.getByLabelText(sr.partnersPage.apply.form.fields.venueName.label, { exact: false }),
    {
      target: { value: 'Pekara Ogled' },
    },
  );
  fireEvent.change(
    screen.getByLabelText(sr.partnersPage.apply.form.fields.contactName.label, { exact: false }),
    {
      target: { value: 'Ana Anić' },
    },
  );
  fireEvent.change(
    screen.getByLabelText(sr.partnersPage.apply.form.fields.email.label, { exact: false }),
    {
      target: { value: 'ana@pekaraogled.test' },
    },
  );
  fireEvent.change(
    screen.getByLabelText(sr.partnersPage.apply.form.fields.phone.label, { exact: false }),
    {
      target: { value: '0641234567' },
    },
  );
  fireEvent.change(
    screen.getByLabelText(sr.partnersPage.apply.form.fields.address.label, { exact: false }),
    {
      target: { value: 'Cara Dušana 12, Beograd' },
    },
  );
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: sr.partnersPage.apply.form.submit }));
}

describe('LeadForm', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sr');
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  for (const [locale, copy] of Object.entries(LOCALE_COPY)) {
    it(`renders all fields + labels in "${locale}" without raw i18n keys`, async () => {
      await i18n.changeLanguage(locale);
      renderForm();
      expect(screen.getByText(copy.partnersPage.apply.form.title)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: copy.partnersPage.apply.form.submit }),
      ).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(RAW_KEY_PATTERN);
    });
  }

  it('renders the honeypot field visually hidden (not display:none) and out of tab order', () => {
    renderForm();
    const honeypot = document.querySelector('input[name="website"]');
    expect(honeypot).not.toBeNull();
    expect(honeypot).toHaveAttribute('tabindex', '-1');
    expect(honeypot).toHaveAttribute('autocomplete', 'off');
    expect(honeypot).toHaveAttribute('aria-hidden', 'true');
    expect(honeypot).not.toHaveStyle({ display: 'none' });
  });

  it('marks required fields with a placeholder + realistic Serbian example values', () => {
    renderForm();
    expect(screen.getByPlaceholderText(FORM_PLACEHOLDER_VENUE_NAME)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(FORM_PLACEHOLDER_CONTACT_NAME)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(FORM_PLACEHOLDER_EMAIL)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(FORM_PLACEHOLDER_ADDRESS)).toBeInTheDocument();
  });

  it('shows the required-fields banner when a required field is left empty', () => {
    renderForm();
    submit();
    expect(screen.getByText(sr.partnersPage.apply.form.errors.required)).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows the email-format banner when the email fails the format regex', () => {
    renderForm();
    fillRequiredFields();
    fireEvent.change(
      screen.getByLabelText(sr.partnersPage.apply.form.fields.email.label, { exact: false }),
      {
        target: { value: 'not-an-email' },
      },
    );
    submit();
    expect(screen.getByText(sr.partnersPage.apply.form.errors.email)).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('submits the parsed payload (incl. an empty honeypot) and shows the success state with the email', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    renderForm();
    fillRequiredFields();
    submit();

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('http://localhost:3000/public/partner-lead');
    expect(init).toMatchObject({ method: 'POST' });
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body).toMatchObject({
      venueName: 'Pekara Ogled',
      contactName: 'Ana Anić',
      email: 'ana@pekaraogled.test',
      phone: '0641234567',
      venueType: 'BAKERY',
      venueCount: 1,
      address: 'Cara Dušana 12, Beograd',
      website: '',
    });

    await waitFor(() =>
      expect(screen.getByText(sr.partnersPage.apply.form.success.title)).toBeInTheDocument(),
    );
    expect(screen.getByText('ana@pekaraogled.test', { exact: false })).toBeInTheDocument();

    fireEvent.click(screen.getByText(sr.partnersPage.apply.form.success.reset));
    expect(
      screen.getByLabelText(sr.partnersPage.apply.form.fields.venueName.label, { exact: false }),
    ).toHaveValue('');
  });

  it('shows the network-error banner on a non-ok response', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'SOME_ERROR' }), { status: 500 }),
    );
    renderForm();
    fillRequiredFields();
    submit();

    await waitFor(() =>
      expect(screen.getByText(sr.partnersPage.apply.form.errors.network)).toBeInTheDocument(),
    );
  });

  it('shows the network-error banner when fetch throws', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    renderForm();
    fillRequiredFields();
    submit();

    await waitFor(() =>
      expect(screen.getByText(sr.partnersPage.apply.form.errors.network)).toBeInTheDocument(),
    );
  });

  it('guards against a double-fire submit -- fetch is called exactly once', async () => {
    let resolveFetch: (response: Response) => void = () => {};
    vi.mocked(fetch).mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    renderForm();
    fillRequiredFields();
    const form = screen
      .getByRole('button', { name: sr.partnersPage.apply.form.submit })
      .closest('form') as HTMLFormElement;

    // Two submit events fired back-to-back (e.g. Enter-to-submit racing a
    // click, or a double click before the button's `disabled` attribute
    // commits) -- the synchronous `submitting` guard in handleSubmit, not
    // just the disabled attribute, must make the second one a no-op.
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(fetch).toHaveBeenCalledTimes(1);

    resolveFetch(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await waitFor(() =>
      expect(screen.getByText(sr.partnersPage.apply.form.success.title)).toBeInTheDocument(),
    );
  });

  it('shows the pending label + aria-busy while a submission is in flight', async () => {
    let resolveFetch: (response: Response) => void = () => {};
    vi.mocked(fetch).mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    renderForm();
    fillRequiredFields();
    submit();

    const button = await screen.findByRole('button', {
      name: sr.partnersPage.apply.form.submitting,
    });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');

    resolveFetch(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await waitFor(() =>
      expect(screen.getByText(sr.partnersPage.apply.form.success.title)).toBeInTheDocument(),
    );
  });

  it('moves focus to the error banner (role=alert) when validation fails', () => {
    renderForm();
    submit();
    const banner = screen.getByRole('alert');
    expect(banner).toHaveTextContent(sr.partnersPage.apply.form.errors.required);
    expect(banner).toHaveFocus();
  });

  it('moves focus to the success title on a successful submit', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    renderForm();
    fillRequiredFields();
    submit();

    await waitFor(() =>
      expect(screen.getByText(sr.partnersPage.apply.form.success.title)).toHaveFocus(),
    );
  });

  it('falls back to the required banner when a value passes manual checks but fails schema validation', () => {
    renderForm();
    fillRequiredFields();
    // 121 chars -- passes the manual "non-empty" required check but fails
    // partnerLeadInputSchema's venueName max(120), exercising the
    // safeParse-failure fallback path (no dedicated i18n message for this,
    // so it must fall back to the same required-fields banner, never a raw
    // Zod error).
    fireEvent.change(
      screen.getByLabelText(sr.partnersPage.apply.form.fields.venueName.label, { exact: false }),
      { target: { value: 'a'.repeat(121) } },
    );
    submit();
    expect(screen.getByRole('alert')).toHaveTextContent(sr.partnersPage.apply.form.errors.required);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('clearing venue count still submits venueCount 1, never a visible/sent "0"', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    renderForm();
    fillRequiredFields();
    const venueCountInput = screen.getByLabelText(
      sr.partnersPage.apply.form.fields.venueCount.label,
      { exact: false },
    );
    fireEvent.change(venueCountInput, { target: { value: '' } });
    // The visible value must never collapse to "0" (Number('') === 0, not
    // NaN) -- it stays blank while the user is mid-edit.
    expect(venueCountInput).toHaveValue(null);

    submit();

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const [, init] = vi.mocked(fetch).mock.calls[0];
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body).toMatchObject({ venueCount: 1 });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
