import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { renderWithProviders } from '../../test/render';
import { EditChainDialog } from './edit-chain-dialog';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { ApiError, apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const CH1 = '0192f0c0-0000-7000-8000-0000000000c1';

interface ChainProps {
  id: string;
  name: string;
  pib: string;
  registrationNumber: string;
  contactEmail: string | null;
  contactPhone: string | null;
  billingEmail: string | null;
}

function baseChain(): ChainProps {
  return {
    id: CH1,
    name: 'Uzorak d.o.o.',
    pib: '108452391',
    registrationNumber: '20887431',
    contactEmail: 'kontakt@uzorak.test',
    contactPhone: '+381601234567',
    billingEmail: 'fakture@uzorak.test',
  };
}

function renderDialog(overrides: Partial<ChainProps> = {}, onOpenChange = vi.fn()) {
  renderWithProviders(
    <EditChainDialog open onOpenChange={onOpenChange} chain={{ ...baseChain(), ...overrides }} />,
  );
  return { onOpenChange };
}

describe('EditChainDialog', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    apiFetchMock.mockResolvedValue(undefined as never);
  });

  it('renders the prefilled identity + contact values', async () => {
    renderDialog();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Izmeni podatke lanca')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Naziv lanca')).toHaveValue('Uzorak d.o.o.');
    expect(within(dialog).getByLabelText('PIB')).toHaveValue('108452391');
    expect(within(dialog).getByLabelText('Matični broj')).toHaveValue('20887431');
    expect(within(dialog).getByLabelText('Kontakt e-pošta (opciono)')).toHaveValue(
      'kontakt@uzorak.test',
    );
    expect(within(dialog).getByLabelText('Kontakt telefon (opciono)')).toHaveValue('+381601234567');
    expect(within(dialog).getByLabelText('Mejl za fakture (opciono)')).toHaveValue(
      'fakture@uzorak.test',
    );
    // No pricing / owner / logo controls here.
    expect(within(dialog).queryByLabelText('Provizija po kesi')).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('E-pošta vlasnika')).not.toBeInTheDocument();
  });

  it('submitting valid data PATCHes the full update body and closes', async () => {
    const { onOpenChange } = renderDialog();
    const dialog = await screen.findByRole('dialog');
    const name = within(dialog).getByLabelText('Naziv lanca');
    await userEvent.clear(name);
    await userEvent.type(name, 'Uzorak plus');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${CH1}`, {
        method: 'PATCH',
        body: {
          name: 'Uzorak plus',
          pib: '108452391',
          registrationNumber: '20887431',
          contactEmail: 'kontakt@uzorak.test',
          contactPhone: '+381601234567',
          billingEmail: 'fakture@uzorak.test',
        },
      }),
    );
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('sends explicit null for cleared optional fields', async () => {
    renderDialog({ contactEmail: null, contactPhone: null, billingEmail: null });
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${CH1}`, {
        method: 'PATCH',
        body: {
          name: 'Uzorak d.o.o.',
          pib: '108452391',
          registrationNumber: '20887431',
          contactEmail: null,
          contactPhone: null,
          billingEmail: null,
        },
      }),
    );
  });

  it('shows the PIB-taken message on ONBOARDING_PIB_TAKEN', async () => {
    apiFetchMock.mockRejectedValue(new ApiError('ONBOARDING_PIB_TAKEN', 409));
    renderDialog();
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));
    expect(await within(dialog).findByText('PIB je već registrovan u mreži.')).toBeInTheDocument();
  });

  it('disables save while the PIB is invalid', async () => {
    renderDialog();
    const dialog = await screen.findByRole('dialog');
    const pib = within(dialog).getByLabelText('PIB');
    await userEvent.clear(pib);
    await userEvent.type(pib, '123');
    expect(within(dialog).getByRole('button', { name: 'Sačuvaj' })).toBeDisabled();
  });
});
