import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { renderWithProviders } from '../../test/render';
import { NewChainDialog } from './new-chain-dialog';
import { trialDateBounds } from './trial-draft';

/**
 * The DatePicker's day grid renders through a Radix Popover portal — it lands
 * outside the Dialog's DOM subtree, so it must be queried via the top-level
 * `screen`, never `within(dialog)` (same contract as `date-picker.test.tsx`).
 */
function dayButton(iso: string): HTMLButtonElement {
  const grid = screen.getByRole('grid');
  const button = grid.querySelector(`[data-day="${iso}"] .rdp-day_button`);
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error(`day ${iso} is not a button in the calendar`);
  }
  return button;
}

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const NEW_ID = '0192f0c0-0000-7000-8000-0000000000c9';

async function fillRequired(dialog: HTMLElement) {
  await userEvent.type(within(dialog).getByLabelText('Naziv lanca'), 'Novi lanac d.o.o.');
  await userEvent.type(within(dialog).getByLabelText('PIB'), '108452391');
  await userEvent.type(within(dialog).getByLabelText('Matični broj'), '20887431');
  await userEvent.type(within(dialog).getByLabelText('Ime i prezime vlasnika'), 'Ana Anić');
  await userEvent.type(within(dialog).getByLabelText('E-pošta vlasnika'), 'ana@lanac.test');
  // Trial config: tests unrelated to the trial section pick the
  // simplest valid triple — „Bez probnog perioda" needs no DatePicker pick.
  await userEvent.click(within(dialog).getByRole('button', { name: 'Bez probnog perioda' }));
}

describe('NewChainDialog — billingEmail', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    apiFetchMock.mockResolvedValue({ chain: { id: NEW_ID } } as never);
  });

  it('submits without a billingEmail key when the field is left empty', async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await fillRequired(dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Napravi lanac' }));
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    const body = apiFetchMock.mock.calls[0]?.[1]?.body as Record<string, unknown>;
    expect(body).not.toHaveProperty('billingEmail');
  });

  it('includes a filled valid billingEmail in the create body', async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await fillRequired(dialog);
    await userEvent.type(
      within(dialog).getByLabelText('Mejl za fakture (opciono)'),
      'fakture@lanac.test',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Napravi lanac' }));
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    const body = apiFetchMock.mock.calls[0]?.[1]?.body as Record<string, unknown>;
    expect(body.billingEmail).toBe('fakture@lanac.test');
  });

  it('blocks submit while a filled billingEmail is invalid', async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await fillRequired(dialog);
    await userEvent.type(within(dialog).getByLabelText('Mejl za fakture (opciono)'), 'nije-email');
    expect(within(dialog).getByRole('button', { name: 'Napravi lanac' })).toBeDisabled();
  });

  it('includes filled contactEmail + contactPhone, omits them when empty', async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await fillRequired(dialog);
    await userEvent.type(
      within(dialog).getByLabelText('Kontakt e-pošta (opciono)'),
      'kontakt@lanac.test',
    );
    await userEvent.type(
      within(dialog).getByLabelText('Kontakt telefon (opciono)'),
      '+381 60 123 4567',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Napravi lanac' }));
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    const body = apiFetchMock.mock.calls[0]?.[1]?.body as Record<string, unknown>;
    expect(body.contactEmail).toBe('kontakt@lanac.test');
    expect(body.contactPhone).toBe('+381 60 123 4567');
    expect(body).not.toHaveProperty('billingEmail');
  });

  it('blocks submit while a filled contactPhone is invalid', async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await fillRequired(dialog);
    await userEvent.type(within(dialog).getByLabelText('Kontakt telefon (opciono)'), '12');
    expect(within(dialog).getByRole('button', { name: 'Napravi lanac' })).toBeDisabled();
  });
});

describe('NewChainDialog — fee model switch', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    apiFetchMock.mockResolvedValue({ chain: { id: NEW_ID } } as never);
  });

  it('defaults to FIXED 80 RSD and sends the explicit either/or shape', async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await fillRequired(dialog);
    expect(within(dialog).getByRole('button', { name: 'Fiksno' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(dialog).getByLabelText('Provizija po kesi')).toHaveValue('80');
    expect(within(dialog).getAllByText('RSD', { selector: 'span' })).toHaveLength(2);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Napravi lanac' }));
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    const body = apiFetchMock.mock.calls[0]?.[1]?.body as Record<string, unknown>;
    expect(body.feeModel).toBe('FIXED');
    expect(body.bagFee).toBe(80);
    expect(body.bagFeePercentBp).toBeNull();
  });

  it('PERCENT: the suffix flips to %, a locale-tolerant "12,5" becomes 1250 bp, bagFee null', async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await fillRequired(dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Procenat od cene kese' }));
    expect(within(dialog).getByText('%', { selector: 'span' })).toBeInTheDocument();
    // Only the monthly fee keeps its RSD suffix.
    expect(within(dialog).getAllByText('RSD', { selector: 'span' })).toHaveLength(1);
    expect(
      within(dialog).getByText(
        'Procenat se obračunava od cene svake preuzete kese i zaokružuje na ceo dinar.',
      ),
    ).toBeInTheDocument();
    const field = within(dialog).getByLabelText('Provizija po kesi');
    // The 80 RSD default is NOT a sensible percent — the field is emptied on switch.
    expect(field).toHaveValue('');
    expect(within(dialog).getByRole('button', { name: 'Napravi lanac' })).toBeDisabled();
    await userEvent.type(field, '12,5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Napravi lanac' }));
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    const body = apiFetchMock.mock.calls[0]?.[1]?.body as Record<string, unknown>;
    expect(body.feeModel).toBe('PERCENT');
    expect(body.bagFeePercentBp).toBe(1250);
    expect(body.bagFee).toBeNull();
    expect(body.monthlyFeePerVenue).toBe(1200);
  });

  it('PERCENT: accepts a dot decimal too and blocks out-of-range / 3-decimal input', async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await fillRequired(dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Procenat od cene kese' }));
    const field = within(dialog).getByLabelText('Provizija po kesi');
    const confirm = within(dialog).getByRole('button', { name: 'Napravi lanac' });
    await userEvent.type(field, '100,01');
    expect(confirm).toBeDisabled();
    await userEvent.clear(field);
    await userEvent.type(field, '0');
    expect(confirm).toBeDisabled();
    await userEvent.clear(field);
    await userEvent.type(field, '12,345');
    expect(confirm).toBeDisabled();
    await userEvent.clear(field);
    await userEvent.type(field, '15.5');
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    const body = apiFetchMock.mock.calls[0]?.[1]?.body as Record<string, unknown>;
    expect(body.bagFeePercentBp).toBe(1550);
  });

  it("switching models keeps each model's typed text (FIXED 80 default, PERCENT what was typed)", async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    const group = within(dialog).getByRole('group', { name: 'Model provizije' });
    await userEvent.click(within(group).getByRole('button', { name: 'Procenat od cene kese' }));
    await userEvent.type(within(dialog).getByLabelText('Provizija po kesi'), '15');
    await userEvent.click(within(group).getByRole('button', { name: 'Fiksno' }));
    expect(within(dialog).getByLabelText('Provizija po kesi')).toHaveValue('80');
    await userEvent.click(within(group).getByRole('button', { name: 'Procenat od cene kese' }));
    expect(within(dialog).getByLabelText('Provizija po kesi')).toHaveValue('15');
  });

  it('shows an inline error + aria-invalid for an invalid percent or amount', async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByLabelText('Provizija po kesi');
    expect(field).toHaveAttribute('aria-invalid', 'false');
    await userEvent.clear(field);
    await userEvent.type(field, '12,5');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByText('Unesi ceo pozitivan iznos u RSD.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Procenat od cene kese' }));
    // Empty percent is invalid too — the message tells the admin what to type.
    expect(field).toHaveAttribute('aria-invalid', 'true');
    const message = 'Unesi procenat od 0,01 do 100, najviše dve decimale.';
    expect(within(dialog).getByText(message)).toBeInTheDocument();
    await userEvent.type(field, '12,345');
    expect(within(dialog).getByText(message)).toBeInTheDocument();
    await userEvent.clear(field);
    await userEvent.type(field, '12,5');
    expect(field).toHaveAttribute('aria-invalid', 'false');
    expect(within(dialog).queryByText(message)).not.toBeInTheDocument();
  });
});

describe('trial section', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    apiFetchMock.mockResolvedValue({ chain: { id: NEW_ID } } as never);
  });

  it('default mode „Do datuma": picking a date sends trialUntil + trialDays 0', async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Naziv lanca'), 'Novi lanac d.o.o.');
    await userEvent.type(within(dialog).getByLabelText('PIB'), '108452391');
    await userEvent.type(within(dialog).getByLabelText('Matični broj'), '20887431');
    await userEvent.type(within(dialog).getByLabelText('Ime i prezime vlasnika'), 'Ana Anić');
    await userEvent.type(within(dialog).getByLabelText('E-pošta vlasnika'), 'ana@lanac.test');
    // „Do datuma" is the default mode — no chip click needed.
    expect(within(dialog).getByRole('button', { name: 'Do datuma' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Besplatno do' }));
    await screen.findByRole('grid');
    const { min } = trialDateBounds(new Date());
    await userEvent.click(dayButton(min));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Napravi lanac' }));
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    const body = apiFetchMock.mock.calls[0]?.[1]?.body as Record<string, unknown>;
    expect(body.trialDays).toBe(0);
    expect(body.trialStartMode).toBe('FIRST_PUBLISH');
    expect(body.trialUntil).toEqual(new Date(`${min}T00:00:00`));
  });

  it('„Broj dana" mode sends trialDays + null trialUntil + chosen start mode', async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await fillRequired(dialog);
    // fillRequired lands on „Bez probnog perioda" — switch to „Broj dana".
    await userEvent.click(within(dialog).getByRole('button', { name: 'Broj dana' }));
    const daysField = within(dialog).getByLabelText('Trajanje (dana)');
    await userEvent.clear(daysField);
    await userEvent.type(daysField, '60');
    await userEvent.click(within(dialog).getByRole('button', { name: 'od aktivacije lokala' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Napravi lanac' }));
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    const body = apiFetchMock.mock.calls[0]?.[1]?.body as Record<string, unknown>;
    expect(body.trialDays).toBe(60);
    expect(body.trialUntil).toBeNull();
    expect(body.trialStartMode).toBe('ACTIVATION');
  });

  it('„Bez triala" sends the zero triple', async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    // fillRequired already lands on „Bez probnog perioda".
    await fillRequired(dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Napravi lanac' }));
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    const body = apiFetchMock.mock.calls[0]?.[1]?.body as Record<string, unknown>;
    expect(body.trialDays).toBe(0);
    expect(body.trialStartMode).toBe('FIRST_PUBLISH');
    expect(body.trialUntil).toBeNull();
  });

  it('„Do datuma" without a picked date blocks submit', async () => {
    renderWithProviders(<NewChainDialog open onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Naziv lanca'), 'Novi lanac d.o.o.');
    await userEvent.type(within(dialog).getByLabelText('PIB'), '108452391');
    await userEvent.type(within(dialog).getByLabelText('Matični broj'), '20887431');
    await userEvent.type(within(dialog).getByLabelText('Ime i prezime vlasnika'), 'Ana Anić');
    await userEvent.type(within(dialog).getByLabelText('E-pošta vlasnika'), 'ana@lanac.test');
    // Default mode is „Do datuma" and no date has been picked.
    expect(within(dialog).getByRole('button', { name: 'Napravi lanac' })).toBeDisabled();
  });
});
