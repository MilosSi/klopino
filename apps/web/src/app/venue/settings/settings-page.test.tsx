import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { renderWithProviders } from '../../../test/render';
import { ChainSettingsSection } from './settings-page';

vi.mock('../../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const CHAIN_ID = '0192f0c0-0000-7000-8000-0000000000c1';

const me = {
  id: '0192f0c0-0000-7000-8000-0000000000e1',
  email: 'owner@x.test',
  name: 'Nikola Vlasnik',
  role: 'CHAIN_OWNER' as const,
  chainId: CHAIN_ID,
  chainName: 'Pekara Primer',
  avatarUrl: null,
  venues: [],
};

const settings = {
  id: CHAIN_ID,
  name: 'Pekara Primer',
  pib: '96000001',
  contactEmail: 'info@pekaraprimer.test',
  contactPhone: null,
  logoUrl: null,
  feeModel: 'FIXED' as 'FIXED' | 'PERCENT',
  bagFee: 80 as number | null,
  bagFeePercentBp: null as number | null,
  monthlyFeePerVenue: 1000,
};

function mockSettings(overrides: Partial<typeof settings> = {}) {
  const current = { ...settings, ...overrides };
  apiFetchMock.mockImplementation((path: string, options?: { method?: string }) => {
    const method = options?.method ?? 'GET';
    if (path === `/chains/${CHAIN_ID}/settings` && method === 'GET') {
      return Promise.resolve(current);
    }
    if (path === `/chains/${CHAIN_ID}/settings` && method === 'PATCH') {
      return Promise.resolve(current);
    }
    if (path === `/chains/${CHAIN_ID}/logo-upload-url` && method === 'POST') {
      return Promise.resolve({
        url: 'https://storage.local/post',
        fields: { sig: 'x' },
        key: `chain-logos/${CHAIN_ID}/new.png`,
        constraints: {},
      });
    }
    return Promise.resolve(undefined);
  });
}

beforeEach(() => {
  apiFetchMock.mockReset();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 204 }));
});

describe('ChainSettingsSection', () => {
  it('shows identity + contacts as a form; PRICES are read-only text with the Klopino note', async () => {
    mockSettings();
    renderWithProviders(<ChainSettingsSection me={me} />);

    expect(await screen.findByLabelText('Naziv lanca')).toHaveValue('Pekara Primer');
    expect(screen.getByLabelText('Kontakt email')).toHaveValue('info@pekaraprimer.test');
    expect(screen.getByLabelText('Kontakt telefon')).toHaveValue('');
    // PIB is displayed, never editable.
    expect(screen.getByText('96000001')).toBeInTheDocument();
    expect(screen.queryByLabelText('PIB')).not.toBeInTheDocument();

    // Prices: visible amounts, no inputs, the note says who changes them.
    expect(screen.getByText(/80 RSD/)).toBeInTheDocument();
    expect(screen.getByText(/1.000 RSD|1\.000 RSD/)).toBeInTheDocument();
    expect(screen.getAllByText(/menja Klopino tim/).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText(/Naknada po kesi/)).not.toBeInTheDocument();

    // Logo is a field of the SAME form, with its own format note.
    expect(screen.getByLabelText('Logo lanca')).toBeInTheDocument();
    expect(screen.getByText(/128×128/)).toBeInTheDocument();
  });

  it('a PERCENT chain shows `15 %` per bag plus the rounding note — never the raw bp', async () => {
    mockSettings({ feeModel: 'PERCENT', bagFee: null, bagFeePercentBp: 1500 });
    renderWithProviders(<ChainSettingsSection me={me} />);
    expect(await screen.findByText('15 %')).toBeInTheDocument();
    expect(screen.queryByText(/1500/)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Procenat se obračunava od cene svake preuzete kese i zaokružuje na ceo dinar.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/1.000 RSD|1\.000 RSD/)).toBeInTheDocument();
  });

  it('saves only what changed — a rename PATCHes just the name', async () => {
    const user = userEvent.setup();
    mockSettings();
    renderWithProviders(<ChainSettingsSection me={me} />);

    const name = await screen.findByLabelText('Naziv lanca');
    await user.clear(name);
    await user.type(name, 'Primer & Uzorak');
    await user.click(screen.getByRole('button', { name: 'Sačuvaj' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/chains/${CHAIN_ID}/settings`,
        expect.objectContaining({ method: 'PATCH', body: { name: 'Primer & Uzorak' } }),
      );
    });
  });

  it('a garbage phone shows a FIELD-LEVEL message and never calls the API', async () => {
    const user = userEvent.setup();
    mockSettings();
    renderWithProviders(<ChainSettingsSection me={me} />);

    const phone = await screen.findByLabelText('Kontakt telefon');
    await user.clear(phone);
    await user.type(phone, '46456465fd4654sadasda');
    apiFetchMock.mockClear();
    await user.click(screen.getByRole('button', { name: 'Sačuvaj' }));

    expect(
      await screen.findByText('Unesi ispravan broj telefona — samo cifre, npr. +381 60 123 4567.'),
    ).toBeInTheDocument();
    expect(apiFetchMock).not.toHaveBeenCalledWith(
      `/chains/${CHAIN_ID}/settings`,
      expect.anything(),
    );

    // Typing again clears the message.
    await user.type(phone, '1');
    expect(
      screen.queryByText('Unesi ispravan broj telefona — samo cifre, npr. +381 60 123 4567.'),
    ).not.toBeInTheDocument();
  });

  it('clearing a contact sends null (removed, not empty string)', async () => {
    const user = userEvent.setup();
    mockSettings();
    renderWithProviders(<ChainSettingsSection me={me} />);

    const email = await screen.findByLabelText('Kontakt email');
    await user.clear(email);
    await user.click(screen.getByRole('button', { name: 'Sačuvaj' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/chains/${CHAIN_ID}/settings`,
        expect.objectContaining({ method: 'PATCH', body: { contactEmail: null } }),
      );
    });
  });

  it('logo upload rides the same save: presign, then PATCH with the key', async () => {
    const user = userEvent.setup();
    mockSettings();
    renderWithProviders(<ChainSettingsSection me={me} />);

    await user.upload(
      await screen.findByLabelText('Logo lanca'),
      new File(['x'], 'logo.png', { type: 'image/png' }),
    );
    await user.click(screen.getByRole('button', { name: 'Sačuvaj' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/chains/${CHAIN_ID}/logo-upload-url`,
        expect.objectContaining({ method: 'POST' }),
      );
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/chains/${CHAIN_ID}/settings`,
        expect.objectContaining({
          method: 'PATCH',
          body: { logoKey: `chain-logos/${CHAIN_ID}/new.png` },
        }),
      );
    });
  });

  it('has no axe violations', async () => {
    mockSettings();
    const { container } = renderWithProviders(<ChainSettingsSection me={me} />);
    await screen.findByLabelText('Naziv lanca');
    expect(await axe(container)).toHaveNoViolations();
  });
});
