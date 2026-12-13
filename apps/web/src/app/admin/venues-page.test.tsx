import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { formatDate } from '../../lib/format';
import { renderWithProviders } from '../../test/render';
import { AdminVenuesPage } from './venues-page';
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
vi.mock('../../lib/upload-image', () => ({ uploadImageVia: vi.fn() }));
import { ApiError, apiFetch } from '../../lib/api-client';
import { uploadImageVia } from '../../lib/upload-image';
const apiFetchMock = vi.mocked(apiFetch);
const uploadMock = vi.mocked(uploadImageVia);

/** Global mock-call order (shared vitest counter) for a matching apiFetch call. */
function apiCallOrder(predicate: (path: string, options?: { method?: string }) => boolean): number {
  const index = apiFetchMock.mock.calls.findIndex(([path, options]) =>
    predicate(String(path), options as { method?: string } | undefined),
  );
  const order = apiFetchMock.mock.invocationCallOrder[index];
  if (index < 0 || order === undefined) throw new Error('no matching apiFetch call');
  return order;
}

const CH1 = '0192f0c0-0000-7000-8000-0000000000c1';
const CH2 = '0192f0c0-0000-7000-8000-0000000000c2';
const CH3 = '0192f0c0-0000-7000-8000-0000000000c3';
const CH4 = '0192f0c0-0000-7000-8000-0000000000c4';
const CH5 = '0192f0c0-0000-7000-8000-0000000000c5';
const V1 = '0192f0c0-0000-7000-8000-0000000000a1';
const V2 = '0192f0c0-0000-7000-8000-0000000000a2';
const V3 = '0192f0c0-0000-7000-8000-0000000000a3';
const V4 = '0192f0c0-0000-7000-8000-0000000000a4';
const NEW_CHAIN = '0192f0c0-0000-7000-8000-0000000000ff';

/** Safe indexed access under noUncheckedIndexedAccess. */
function at<T>(items: T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`no item at ${index}`);
  return item;
}

const fmtInt = (value: number) => new Intl.NumberFormat('sr-Latn-RS').format(value);
const fmtPct = (value: number) =>
  new Intl.NumberFormat('sr-Latn-RS', {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);

const VENUE_ITEMS = [
  {
    id: V1,
    name: 'Pekara Uzorak — centar',
    chainId: CH1,
    chainName: 'Uzorak d.o.o.',
    address: 'Njegoševa 42, Beograd',
    status: 'ACTIVE',
    createdAt: '2026-03-14T10:00:00.000Z',
    trialEndsAt: '2099-01-01T00:00:00.000Z',
  },
  {
    id: V2,
    name: 'Pekara Sunce',
    chainId: CH1,
    chainName: 'Uzorak d.o.o.',
    address: 'Njegoševa 8, Beograd',
    status: 'ONBOARDING',
    createdAt: '2026-07-21T10:00:00.000Z',
    trialEndsAt: null,
  },
  {
    id: V3,
    name: 'Poslastičarnica Ledena',
    chainId: null,
    chainName: null,
    address: 'Kralja Petra 9, Beograd',
    status: 'SUSPENDED',
    createdAt: '2026-06-18T10:00:00.000Z',
    trialEndsAt: '2026-01-10T00:00:00.000Z',
  },
  {
    id: V4,
    name: 'Pekara Stari mlin',
    chainId: null,
    chainName: null,
    address: 'Makenzijeva 60, Beograd',
    status: 'TERMINATED',
    createdAt: '2026-02-11T10:00:00.000Z',
    trialEndsAt: null,
  },
];

const VENUES_ENVELOPE = {
  items: VENUE_ITEMS,
  total: 42,
  statusCounts: { ACTIVE: 38, ONBOARDING: 3, SUSPENDED: 1, TERMINATED: 0 },
  page: 1,
  pageSize: 12,
};

const CHAIN_ITEMS = [
  {
    id: CH1,
    name: 'Uzorak d.o.o.',
    pib: '108452391',
    status: 'ACTIVE',
    ownerEmail: 'nikola.djordjevic@uzorak.test',
    venueCount: 3,
    soldTotal: 224,
    noShowRate: 0.268,
    noShowFlagged: true,
    noShowCount: 60,
    feeModel: 'FIXED',
    bagFee: 40,
    bagFeePercentBp: null,
    monthlyFeePerVenue: 1000,
  },
  {
    id: CH2,
    name: 'Mlekara Proba a.d.',
    pib: '101223877',
    status: 'ACTIVE',
    ownerEmail: 'vlasnik@mlekaraproba.test',
    venueCount: 1,
    soldTotal: 96,
    noShowRate: 0.271,
    noShowFlagged: true,
    noShowCount: 26,
    // A PERCENT chain — the list column renders `12,5 %`, never the raw bp.
    feeModel: 'PERCENT',
    bagFee: null,
    bagFeePercentBp: 1250,
    monthlyFeePerVenue: 1000,
  },
  {
    id: CH3,
    name: 'Probni marketi d.o.o.',
    pib: '106778120',
    status: 'ACTIVE',
    ownerEmail: 'office@probnimarketi.test',
    venueCount: 2,
    soldTotal: 302,
    noShowRate: 0.083,
    noShowFlagged: false,
    noShowCount: 25,
    feeModel: 'FIXED',
    bagFee: 40,
    bagFeePercentBp: null,
    monthlyFeePerVenue: 1000,
  },
  {
    id: CH4,
    name: 'Restoran Kalemegdan',
    pib: '107334509',
    status: 'ACTIVE',
    ownerEmail: 'gazda@kalemegdan.test',
    venueCount: 1,
    soldTotal: 214,
    noShowRate: 0.126,
    noShowFlagged: false,
    noShowCount: 27,
    feeModel: 'FIXED',
    bagFee: 40,
    bagFeePercentBp: null,
    monthlyFeePerVenue: 1000,
  },
  {
    id: CH5,
    name: 'Poslastičarnica Ledena',
    pib: '109887432',
    status: 'SUSPENDED',
    ownerEmail: 'ledena@primer.test',
    venueCount: 1,
    soldTotal: 44,
    noShowRate: 0.227,
    noShowFlagged: false,
    noShowCount: 10,
    feeModel: 'FIXED',
    bagFee: 40,
    bagFeePercentBp: null,
    monthlyFeePerVenue: 500,
  },
];

const CHAINS_ENVELOPE = { items: CHAIN_ITEMS, total: 5, page: 1, pageSize: 12 };

type Envelopes = { venues?: typeof VENUES_ENVELOPE; chains?: typeof CHAINS_ENVELOPE };

function mockApi(overrides: Envelopes = {}) {
  const venues = overrides.venues ?? VENUES_ENVELOPE;
  const chains = overrides.chains ?? CHAINS_ENVELOPE;
  apiFetchMock.mockImplementation(((path: string, options?: { method?: string }) => {
    if (options?.method === 'POST') {
      return Promise.resolve({ chain: { id: NEW_CHAIN } } as never);
    }
    if (options?.method === 'PATCH') return Promise.resolve(undefined as never);
    const url = new URL(`http://test.local${path}`);
    if (url.pathname === '/admin/venues') return Promise.resolve(venues as never);
    if (url.pathname === '/admin/chains') return Promise.resolve(chains as never);
    return Promise.reject(new Error(`unexpected ${path}`));
  }) as never);
}

/** Detail stub that also surfaces the router state the dialog navigates with. */
function ChainDetailStub() {
  const location = useLocation();
  const state = location.state as { logoUploadFailed?: boolean } | null;
  return <div>{`CHAIN_DETAIL_STUB${state?.logoUploadFailed ? ' LOGO_FAILED' : ''}`}</div>;
}

function renderPage(route = '/admin/venues') {
  return renderWithProviders(
    <Routes>
      <Route path="/admin/venues" element={<AdminVenuesPage />} />
      <Route path="/admin/chains/:id" element={<ChainDetailStub />} />
    </Routes>,
    { route },
  );
}

describe('AdminVenuesPage — venues tab', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi();
  });

  it('renders the heading, mono counts subtitle, tabs with counts and the Novi lanac button', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Lokali i lanci' })).toBeInTheDocument();
    expect(await screen.findByText('42 lokala · 5 lanaca')).toBeInTheDocument();
    const venuesTab = screen.getByRole('button', { name: /^Lokali/ });
    expect(within(venuesTab).getByText('42')).toBeInTheDocument();
    const chainsTab = screen.getByRole('button', { name: /^Lanci/ });
    expect(within(chainsTab).getByText('5')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Novi lanac/ })).toBeInTheDocument();
  });

  it('renders the status filter pills with statusCounts and NO Raskinuti pill', async () => {
    renderPage();
    const all = await screen.findByRole('button', { name: /^Svi\d/ });
    expect(within(all).getByText('42')).toBeInTheDocument();
    expect(all).toHaveAttribute('aria-pressed', 'true');
    const active = screen.getByRole('button', { name: /Aktivni/ });
    expect(within(active).getByText('38')).toBeInTheDocument();
    const onboarding = screen.getByRole('button', { name: /Uvođenje/ });
    expect(within(onboarding).getByText('3')).toBeInTheDocument();
    const suspended = screen.getByRole('button', { name: /Suspendovani/ });
    expect(within(suspended).getByText('1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Raskinuti/ })).not.toBeInTheDocument();
  });

  it('renders rows: chain subtitle / samostalan lokal, i18n status pills, formatted dates, per-status actions', async () => {
    renderPage();
    expect(await screen.findByText('Pekara Uzorak — centar')).toBeInTheDocument();
    expect(screen.getAllByText('Uzorak d.o.o.').length).toBe(2);
    expect(screen.getAllByText('samostalan lokal').length).toBe(2);
    expect(screen.getByText('Njegoševa 42, Beograd')).toBeInTheDocument();
    // No raw enums: statuses go through i18n.
    expect(screen.getByText('Aktivan')).toBeInTheDocument();
    expect(screen.getByText('Uvođenje', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('Suspendovan')).toBeInTheDocument();
    expect(screen.getByText('Raskinut')).toBeInTheDocument();
    expect(screen.queryByText('ACTIVE')).not.toBeInTheDocument();
    expect(screen.queryByText('TERMINATED')).not.toBeInTheDocument();
    expect(
      screen.getByText(formatDate(new Date('2026-03-14T10:00:00.000Z'), 'sr')),
    ).toBeInTheDocument();
    // Actions per status: ACTIVE+ONBOARDING → suspend, SUSPENDED → reactivate,
    // every non-terminated row → terminate, TERMINATED → inert em-dash.
    expect(screen.getAllByRole('button', { name: 'Suspenduj lokal' }).length).toBe(2);
    expect(screen.getAllByRole('button', { name: 'Reaktiviraj lokal' }).length).toBe(1);
    expect(screen.getAllByRole('button', { name: 'Raskini ugovor' }).length).toBe(3);
    // Em-dashes: the TERMINATED actions cell + the two null-trial cells.
    expect(screen.getAllByText('—').length).toBe(3);
    // Server range label from the envelope.
    expect(screen.getByText('1–12 od 42 · 12 po strani')).toBeInTheDocument();
  });

  it('„Probni period" column — do {datum} for a future trial, istekao {datum} muted for a past one', async () => {
    renderPage();
    await screen.findByText('Pekara Uzorak — centar');
    expect(screen.getByText('Probni period')).toBeInTheDocument();
    expect(
      screen.getByText(`do ${formatDate(new Date('2099-01-01T00:00:00.000Z'), 'sr')}`),
    ).toBeInTheDocument();
    const expired = screen.getByText(
      `istekao ${formatDate(new Date('2026-01-10T00:00:00.000Z'), 'sr')}`,
    );
    expect(expired).toHaveClass('text-muted');
  });

  it('„Podesi probni period" prefills the date and PATCHes the picked one', async () => {
    // Bounded DatePicker: a far-future prefill (2099, elsewhere in this file)
    // would render its default month outside the ±2y calendar range with
    // every day disabled, so this override picks a value the calendar can
    // actually navigate — the DatePicker's own `min` (tomorrow).
    const { min } = trialDateBounds(new Date());
    mockApi({
      venues: {
        ...VENUES_ENVELOPE,
        items: [
          { ...at(VENUE_ITEMS, 0), trialEndsAt: new Date(`${min}T00:00:00`).toISOString() },
          ...VENUE_ITEMS.slice(1),
        ],
      },
    });
    renderPage();
    await screen.findByText('Pekara Uzorak — centar');
    // Every non-terminated row gets the action; the TERMINATED row stays inert.
    const actions = screen.getAllByRole('button', { name: 'Podesi probni period' });
    expect(actions.length).toBe(3);
    await userEvent.click(at(actions, 0)); // V1 — future trial
    const dialog = await screen.findByRole('dialog');
    const trigger = within(dialog).getByLabelText('Traje do (datum)');
    const fmt = new Intl.DateTimeFormat('sr-Latn-RS', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    expect(trigger).toHaveTextContent(fmt.format(new Date(`${min}T00:00:00`)));
    await userEvent.click(trigger);
    await screen.findByRole('grid');
    await userEvent.click(dayButton(min));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/venues/${V1}/trial`, {
        method: 'PATCH',
        body: { trialEndsAt: new Date(`${min}T00:00:00`) },
      });
    });
  });

  it('regression: a saved LOCAL-midnight trial date round-trips through the dialog unchanged', async () => {
    // The dialog saves local midnight; a UTC-based prefill would read one day
    // earlier east of Greenwich and an untouched „Sačuvaj" would silently
    // drift the trial end back a day on every open+save cycle.
    const localMidnight = new Date('2027-06-01T00:00:00');
    mockApi({
      venues: {
        ...VENUES_ENVELOPE,
        items: [{ ...at(VENUE_ITEMS, 0), trialEndsAt: localMidnight.toISOString() }],
        total: 1,
      },
    });
    renderPage();
    await screen.findByText('Pekara Uzorak — centar');
    await userEvent.click(screen.getByRole('button', { name: 'Podesi probni period' }));
    const dialog = await screen.findByRole('dialog');
    const trigger = within(dialog).getByLabelText('Traje do (datum)');
    const fmt = new Intl.DateTimeFormat('sr-Latn-RS', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    expect(trigger).toHaveTextContent(fmt.format(localMidnight));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/venues/${V1}/trial`, {
        method: 'PATCH',
        body: { trialEndsAt: localMidnight },
      });
    });
  });

  it('„Ukini probni period" PATCHes null; a no-trial venue cannot save an empty date', async () => {
    renderPage();
    await screen.findByText('Pekara Uzorak — centar');
    const actions = screen.getAllByRole('button', { name: 'Podesi probni period' });
    await userEvent.click(at(actions, 2)); // V3 — expired trial, still set
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ukini probni period' }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/venues/${V3}/trial`, {
        method: 'PATCH',
        body: { trialEndsAt: null },
      });
    });

    // V2 has no trial: no clear button, and an empty date cannot be saved.
    await userEvent.click(at(screen.getAllByRole('button', { name: 'Podesi probni period' }), 1));
    const second = await screen.findByRole('dialog');
    expect(
      within(second).queryByRole('button', { name: 'Ukini probni period' }),
    ).not.toBeInTheDocument();
    expect(within(second).getByLabelText('Traje do (datum)')).toHaveTextContent('Izaberite datum');
    expect(within(second).getByRole('button', { name: 'Sačuvaj' })).toBeDisabled();
  });

  it('debounces the search input into the q param and resets the page', async () => {
    renderPage('/admin/venues?page=3');
    await screen.findByText('Pekara Sunce');
    const input = screen.getByPlaceholderText('Pretraži lokal, lanac ili PIB');
    await userEvent.type(input, 'Pekara');
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('q=Pekara')),
    );
    const call = apiFetchMock.mock.calls.findLast(([path]) => String(path).includes('q=Pekara'));
    expect(String(call?.[0])).toContain('page=1');
  });

  it('status pill filters server-side and resets the page', async () => {
    renderPage('/admin/venues?page=2');
    await screen.findByText('Pekara Sunce');
    await userEvent.click(screen.getByRole('button', { name: /Aktivni/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('status=ACTIVE')),
    );
    const call = apiFetchMock.mock.calls.findLast(([path]) =>
      String(path).includes('status=ACTIVE'),
    );
    expect(String(call?.[0])).toContain('page=1');
  });

  it('the Svi lanci dropdown filters by chainId', async () => {
    renderPage();
    await screen.findByText('Pekara Sunce');
    await userEvent.click(screen.getByRole('combobox', { name: 'Svi lanci' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Uzorak d.o.o.' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining(`chainId=${CH1}`)),
    );
  });

  it('sorts server-side: Datum ulaska asc on first click, Lokal toggles desc', async () => {
    renderPage();
    await screen.findByText('Pekara Sunce');
    await userEvent.click(screen.getByRole('button', { name: /Datum ulaska/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        expect.stringContaining('sort=createdAt&desc=false'),
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Lokal' }));
    await userEvent.click(screen.getByRole('button', { name: 'Lokal' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('sort=name&desc=true')),
    );
  });

  it('paginates server-side through the numbered footer', async () => {
    renderPage();
    await screen.findByText('Pekara Sunce');
    await userEvent.click(screen.getByRole('button', { name: '2' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('page=2')),
    );
  });

  it('suspend modal: verbatim warning rows, reason required (≥5), PATCH with the reason', async () => {
    renderPage();
    await screen.findByText('Pekara Sunce');
    const [suspendButton] = screen.getAllByRole('button', { name: 'Suspenduj lokal' });
    if (!suspendButton) throw new Error('no suspend button');
    await userEvent.click(suspendButton);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Suspenduj lokal?')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Pekara Uzorak — centar · Njegoševa 42, Beograd'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/nestaje iz aplikacije/)).toBeInTheDocument();
    expect(
      within(dialog).getByText('Aktivne rezervacije ostaju važeće do kraja prozora preuzimanja.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/za dane suspenzije/)).toBeInTheDocument();
    expect(within(dialog).getByText('Razlog suspenzije')).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Suspenduj lokal' });
    expect(confirm).toBeDisabled();
    const reason = within(dialog).getByPlaceholderText('Napomena za internu evidenciju (obavezno)');
    await userEvent.type(reason, 'abcd');
    expect(confirm).toBeDisabled();
    await userEvent.type(reason, 'e');
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/venues/${V1}/suspend`, {
        method: 'PATCH',
        body: { reason: 'abcde' },
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('terminate modal: danger variant with the irreversibility row, PATCH terminate', async () => {
    renderPage();
    await screen.findByText('Pekara Sunce');
    const [terminateButton] = screen.getAllByRole('button', { name: 'Raskini ugovor' });
    if (!terminateButton) throw new Error('no terminate button');
    await userEvent.click(terminateButton);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Raskini ugovor sa lokalom?')).toBeInTheDocument();
    // The API really cancels + notifies, so the row is back.
    expect(within(dialog).getByText(/kupci dobijaju obaveštenje bez strajka/)).toBeInTheDocument();
    expect(within(dialog).getByText('otkazuju', { selector: 'b' })).toBeInTheDocument();
    expect(
      within(dialog).queryByText('Aktivne rezervacije ostaju važeće do kraja prozora preuzimanja.'),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByText(/ne može poništiti/)).toBeInTheDocument();
    expect(within(dialog).getByText('Razlog raskida')).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Raskini ugovor' });
    expect(confirm).toBeDisabled();
    await userEvent.type(
      within(dialog).getByPlaceholderText('Obrazloženje koje ide u ugovornu evidenciju (obavezno)'),
      'Dva dokazana lažna spora',
    );
    await userEvent.click(confirm);
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/venues/${V1}/terminate`, {
        method: 'PATCH',
        body: { reason: 'Dva dokazana lažna spora' },
      }),
    );
  });

  it('reactivate fires directly with NO modal', async () => {
    renderPage();
    await screen.findByText('Pekara Sunce');
    await userEvent.click(screen.getByRole('button', { name: 'Reaktiviraj lokal' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/venues/${V3}/reactivate`, {
        method: 'PATCH',
        body: {},
      }),
    );
  });

  it('maps a 409 VENUE_TERMINATED to the i18n message inside the modal', async () => {
    apiFetchMock.mockImplementation(((path: string, options?: { method?: string }) => {
      if (options?.method === 'PATCH') {
        return Promise.reject(new ApiError('VENUE_TERMINATED', 409));
      }
      const url = new URL(`http://test.local${path}`);
      if (url.pathname === '/admin/venues') return Promise.resolve(VENUES_ENVELOPE as never);
      if (url.pathname === '/admin/chains') return Promise.resolve(CHAINS_ENVELOPE as never);
      return Promise.reject(new Error(`unexpected ${path}`));
    }) as never);
    renderPage();
    await screen.findByText('Pekara Sunce');
    const [suspendButton] = screen.getAllByRole('button', { name: 'Suspenduj lokal' });
    if (!suspendButton) throw new Error('no suspend button');
    await userEvent.click(suspendButton);
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(
      within(dialog).getByPlaceholderText('Napomena za internu evidenciju (obavezno)'),
      'razlog suspenzije',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Suspenduj lokal' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Lokal je već raskinut. Osveži stranicu.',
    );
  });

  it('renders the minimal empty text when the filters match nothing', async () => {
    mockApi({
      venues: {
        ...VENUES_ENVELOPE,
        items: [],
        total: 0,
        statusCounts: { ACTIVE: 0, ONBOARDING: 0, SUSPENDED: 0, TERMINATED: 0 },
      },
    });
    renderPage('/admin/venues?q=xyz');
    expect(await screen.findByText('Nema lokala za zadate filtere.')).toBeInTheDocument();
  });
});

describe('AdminVenuesPage — chains tab', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi();
  });

  it('renders chain rows: owner subtitle, single-venue subtitle, PIB, numbers, pricing, pills, footnote', async () => {
    renderPage('/admin/venues?tab=chains');
    expect(await screen.findByText('Uzorak d.o.o.')).toBeInTheDocument();
    expect(screen.getByText('vlasnik: nikola.djordjevic@uzorak.test')).toBeInTheDocument();
    // Single-venue chains render the sopstveni-ugovor subtitle instead.
    expect(screen.getAllByText('jedan lokal · sopstveni ugovor').length).toBe(3);
    expect(screen.getByText('108452391')).toBeInTheDocument();
    // Pricing column: „40 RSD / 1.000 RSD" mono; a PERCENT chain shows „12,5 % / 1.000 RSD".
    expect(screen.getAllByText(`${fmtInt(40)} RSD / ${fmtInt(1000)} RSD`).length).toBe(3);
    expect(screen.getByText(`12,5 % / ${fmtInt(1000)} RSD`)).toBeInTheDocument();
    expect(screen.queryByText(/1250/)).not.toBeInTheDocument();
    expect(screen.getByText(`${fmtInt(40)} RSD / ${fmtInt(500)} RSD`)).toBeInTheDocument();
    // Rate cells: danger-bold above 25%, count in parens.
    expect(screen.getAllByText(new RegExp(fmtPct(0.268).replace('%', '%')))).not.toHaveLength(0);
    expect(screen.getByText('(60)')).toBeInTheDocument();
    // Red flags on the two >25% chains.
    expect(screen.getAllByRole('img', { name: 'Crvena zastavica' }).length).toBe(2);
    // Status pills via i18n.
    expect(screen.getAllByText('Aktivan').length).toBe(4);
    expect(screen.getByText('Suspendovan')).toBeInTheDocument();
    // Footer range + the footnote caption.
    expect(screen.getByText('1–5 od 5 · 12 po strani')).toBeInTheDocument();
    expect(
      screen.getByText('samostalan lokal = sopstveni lanac za fakturisanje'),
    ).toBeInTheDocument();
  });

  it('row click navigates to the chain detail', async () => {
    renderPage('/admin/venues?tab=chains');
    await userEvent.click(await screen.findByText('Probni marketi d.o.o.'));
    expect(await screen.findByText('CHAIN_DETAIL_STUB')).toBeInTheDocument();
  });

  it('chain search debounces into the chains q param', async () => {
    renderPage('/admin/venues?tab=chains');
    await screen.findByText('Uzorak d.o.o.');
    const input = screen.getByPlaceholderText('Pretraži lokal, lanac ili PIB');
    await userEvent.type(input, 'Mlin');
    await waitFor(() => {
      const call = apiFetchMock.mock.calls.findLast(
        ([path]) => String(path).startsWith('/admin/chains?') && String(path).includes('q=Mlin'),
      );
      expect(call).toBeDefined();
    });
  });
});

describe('AdminVenuesPage — new chain dialog', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    uploadMock.mockReset();
    mockApi();
    // jsdom has no object URLs — the preview needs them.
    Object.assign(URL, {
      createObjectURL: vi.fn(() => 'blob:logo-preview'),
      revokeObjectURL: vi.fn(),
    });
  });

  async function openDialog() {
    renderPage();
    await screen.findByText('Pekara Sunce');
    await userEvent.click(screen.getByRole('button', { name: /Novi lanac/ }));
    return screen.findByRole('dialog');
  }

  it('validates the form and POSTs the invite body WITHOUT a password, then navigates to the new chain', async () => {
    const dialog = await openDialog();
    expect(
      within(dialog).getByText(
        'Prvo lanac, pa lokali. Vlasnik dobija e-poštu sa linkom za postavljanje lozinke i sam dodaje lokale.',
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'Vlasnik dobija e-poštu za postavljanje lozinke; nalog je aktivan tek kada je postavi.',
      ),
    ).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Napravi lanac' });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Naziv lanca'), 'Uzorak d.o.o.');
    await userEvent.type(within(dialog).getByLabelText('PIB'), '108452391');
    await userEvent.type(within(dialog).getByLabelText('Matični broj'), '20887431');
    await userEvent.type(
      within(dialog).getByLabelText('Ime i prezime vlasnika'),
      'Nikola Đorđević',
    );
    expect(confirm).toBeDisabled();
    await userEvent.type(
      within(dialog).getByLabelText('E-pošta vlasnika'),
      'nikola.djordjevic@uzorak.test',
    );
    // Pricing inputs are prefilled with the platform defaults (80 / 1200).
    expect(within(dialog).getByLabelText('Provizija po kesi')).toHaveValue('80');
    expect(within(dialog).getByLabelText('Mesečna osnova po lokalu')).toHaveValue('1200');
    // Trial config: the default mode „Do datuma" still needs a
    // picked date — this happy path exercises „Bez probnog perioda" instead,
    // the DatePicker interaction itself is covered in new-chain-dialog.test.tsx.
    expect(confirm).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bez probnog perioda' }));
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith('/admin/chains', {
        method: 'POST',
        body: {
          name: 'Uzorak d.o.o.',
          pib: '108452391',
          registrationNumber: '20887431',
          feeModel: 'FIXED',
          bagFee: 80,
          bagFeePercentBp: null,
          monthlyFeePerVenue: 1200,
          trialDays: 0,
          trialStartMode: 'FIRST_PUBLISH',
          trialUntil: null,
          firstOwner: { email: 'nikola.djordjevic@uzorak.test', name: 'Nikola Đorđević' },
        },
      }),
    );
    expect(await screen.findByText('CHAIN_DETAIL_STUB')).toBeInTheDocument();
    // Without a picked file the logo pipeline stays silent.
    expect(uploadMock).not.toHaveBeenCalled();
    expect(apiFetchMock.mock.calls.some(([path]) => String(path).endsWith('/logo'))).toBe(false);
  });

  async function fillRequiredFields(dialog: HTMLElement) {
    await userEvent.type(within(dialog).getByLabelText('Naziv lanca'), 'Uzorak d.o.o.');
    await userEvent.type(within(dialog).getByLabelText('PIB'), '108452391');
    await userEvent.type(within(dialog).getByLabelText('Matični broj'), '20887431');
    await userEvent.type(
      within(dialog).getByLabelText('Ime i prezime vlasnika'),
      'Nikola Đorđević',
    );
    await userEvent.type(
      within(dialog).getByLabelText('E-pošta vlasnika'),
      'nikola.djordjevic@uzorak.test',
    );
    // Trial config: the default „Do datuma" mode needs a picked
    // date — these logo-flow tests are unrelated to it, so pick the simplest
    // valid triple instead.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bez probnog perioda' }));
  }

  it('optional logo: label + opciono chip, preview after picking, Ukloni clears it', async () => {
    const dialog = await openDialog();
    expect(within(dialog).getByText('Logo lanca')).toBeInTheDocument();
    expect(within(dialog).getByText('opciono')).toBeInTheDocument();
    const file = new File(['logo'], 'logo.png', { type: 'image/png' });
    await userEvent.upload(within(dialog).getByLabelText('Logo lanca'), file);
    expect(within(dialog).getByAltText('Pregled logotipa')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ukloni' }));
    expect(within(dialog).queryByAltText('Pregled logotipa')).not.toBeInTheDocument();
  });

  it('with a picked file: POST create, then upload target, then PATCH logo — in order', async () => {
    uploadMock.mockResolvedValue('chain-logos/new/logo.png');
    const dialog = await openDialog();
    await fillRequiredFields(dialog);
    const file = new File(['logo'], 'logo.png', { type: 'image/png' });
    await userEvent.upload(within(dialog).getByLabelText('Logo lanca'), file);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Napravi lanac' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${NEW_CHAIN}/logo`, {
        method: 'PATCH',
        body: { logoKey: 'chain-logos/new/logo.png' },
      }),
    );
    expect(uploadMock).toHaveBeenCalledWith(`/admin/chains/${NEW_CHAIN}/logo-upload`, file);
    const createOrder = apiCallOrder((path, options) => {
      return path === '/admin/chains' && options?.method === 'POST';
    });
    const uploadOrder = uploadMock.mock.invocationCallOrder[0];
    const patchOrder = apiCallOrder((path) => path === `/admin/chains/${NEW_CHAIN}/logo`);
    if (uploadOrder === undefined) throw new Error('upload helper never called');
    expect(createOrder).toBeLessThan(uploadOrder);
    expect(uploadOrder).toBeLessThan(patchOrder);
    expect(await screen.findByText('CHAIN_DETAIL_STUB')).toBeInTheDocument();
  });

  it('upload failure after create does NOT fail the dialog — navigates with the retry note state', async () => {
    uploadMock.mockRejectedValue(new ApiError('UPLOAD_FAILED', 0));
    const dialog = await openDialog();
    await fillRequiredFields(dialog);
    const file = new File(['logo'], 'logo.png', { type: 'image/png' });
    await userEvent.upload(within(dialog).getByLabelText('Logo lanca'), file);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Napravi lanac' }));
    expect(await screen.findByText('CHAIN_DETAIL_STUB LOGO_FAILED')).toBeInTheDocument();
    // The confirming PATCH never fires without a verified key.
    expect(apiFetchMock.mock.calls.some(([path]) => String(path).endsWith('/logo'))).toBe(false);
  });

  it('shows the inline PIB error on 409 ONBOARDING_PIB_TAKEN', async () => {
    const dialog = await openDialog();
    apiFetchMock.mockImplementation(((path: string, options?: { method?: string }) => {
      if (options?.method === 'POST') {
        return Promise.reject(new ApiError('ONBOARDING_PIB_TAKEN', 409));
      }
      const url = new URL(`http://test.local${path}`);
      if (url.pathname === '/admin/venues') return Promise.resolve(VENUES_ENVELOPE as never);
      if (url.pathname === '/admin/chains') return Promise.resolve(CHAINS_ENVELOPE as never);
      return Promise.reject(new Error(`unexpected ${path}`));
    }) as never);
    await userEvent.type(within(dialog).getByLabelText('Naziv lanca'), 'Test lanac');
    await userEvent.type(within(dialog).getByLabelText('PIB'), '108452391');
    await userEvent.type(within(dialog).getByLabelText('Matični broj'), '20887431');
    await userEvent.type(within(dialog).getByLabelText('Ime i prezime vlasnika'), 'Petar Perić');
    await userEvent.type(within(dialog).getByLabelText('E-pošta vlasnika'), 'petar@primer.test');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bez probnog perioda' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Napravi lanac' }));
    expect(await within(dialog).findByText('PIB je već registrovan u mreži.')).toBeInTheDocument();
  });
});
