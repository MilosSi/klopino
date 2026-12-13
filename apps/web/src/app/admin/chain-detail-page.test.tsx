import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { formatDate } from '../../lib/format';
import { renderWithProviders } from '../../test/render';
import { AdminChainDetailPage } from './chain-detail-page';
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

const CH1 = '0192f0c0-0000-7000-8000-0000000000c1';
const V1 = '0192f0c0-0000-7000-8000-0000000000a1';
const V2 = '0192f0c0-0000-7000-8000-0000000000a2';
const V3 = '0192f0c0-0000-7000-8000-0000000000a3';

const fmtInt = (value: number) => new Intl.NumberFormat('sr-Latn-RS').format(value);

/** One row = FIXED (bagFee) or PERCENT (bagFeePercentBp, 1500 = 15 %). */
interface PricingRow {
  feeModel: 'FIXED' | 'PERCENT';
  bagFee: number | null;
  bagFeePercentBp: number | null;
  monthlyFeePerVenue: number;
  validFromPeriod: string;
}
const FIXED_40: PricingRow = {
  feeModel: 'FIXED',
  bagFee: 40,
  bagFeePercentBp: null,
  monthlyFeePerVenue: 1000,
  validFromPeriod: '2026-03',
};
const PERCENT_12_5: PricingRow = {
  feeModel: 'PERCENT',
  bagFee: null,
  bagFeePercentBp: 1250,
  monthlyFeePerVenue: 1200,
  validFromPeriod: '2026-08',
};
const fmtPct = (value: number) =>
  new Intl.NumberFormat('sr-Latn-RS', {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
const monthLabel = (date: Date) =>
  new Intl.DateTimeFormat('sr-Latn-RS', { month: 'long', year: 'numeric' }).format(date);
const firstOfNextMonth = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, 1);
};
const toPeriod = (date: Date) =>
  `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}`;
// The API computes both periods (Belgrade calendar); the fixture mirrors them.
const CURRENT_PERIOD = toPeriod(new Date());
const NEXT_PERIOD = toPeriod(firstOfNextMonth());

interface DetailWire {
  chain: {
    id: string;
    name: string;
    pib: string;
    registrationNumber: string;
    status: string;
    createdAt: string;
    logoUrl: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    billingEmail: string | null;
  };
  kpi: {
    venueCounts: { ACTIVE: number; ONBOARDING: number; SUSPENDED: number; TERMINATED: number };
    soldTotal30d: number;
    noShowCount30d: number;
    noShowRate30d: number | null;
    disputesProvenFalse: number;
    disputesOpen: number;
    currentPeriodInvoiceTotal: number | null;
    currentPeriod: string;
    terminationThreshold: number;
  };
  redFlag: {
    above25: boolean;
    worstVenue: { id: string; name: string; noShowRate: number } | null;
  };
  pricing: {
    current: PricingRow;
    pending: PricingRow | null;
    history: PricingRow[];
    nextPeriod?: string;
  };
  trial: { trialDays: number; trialStartMode: string; trialUntil: string | null };
  owner: { name: string; email: string; passwordSetAt: string | null } | null;
  venues: {
    id: string;
    name: string;
    address: string;
    status: string;
    soldTotal30d: number;
    noShowRate30d: number | null;
    noShowFlagged: boolean;
    noShowCount30d: number;
    createdAt: string;
  }[];
}

function makeDetail(overrides: Partial<DetailWire> = {}): DetailWire {
  const detail: DetailWire = {
    chain: {
      id: CH1,
      name: 'Uzorak d.o.o.',
      pib: '108452391',
      registrationNumber: '20887431',
      status: 'ACTIVE',
      createdAt: '2026-03-14T10:00:00.000Z',
      logoUrl: null,
      contactEmail: 'kontakt@uzorak.test',
      contactPhone: '+381601234567',
      billingEmail: 'fakture@uzorak.test',
    },
    kpi: {
      venueCounts: { ACTIVE: 2, ONBOARDING: 1, SUSPENDED: 0, TERMINATED: 0 },
      soldTotal30d: 224,
      noShowCount30d: 60,
      noShowRate30d: 0.268,
      disputesProvenFalse: 1,
      disputesOpen: 2,
      currentPeriodInvoiceTotal: 11880,
      currentPeriod: CURRENT_PERIOD,
      terminationThreshold: 2,
    },
    redFlag: {
      above25: true,
      worstVenue: { id: V1, name: 'Pekara Uzorak — centar', noShowRate: 0.313 },
    },
    pricing: {
      current: FIXED_40,
      pending: null,
      history: [FIXED_40],
    },
    trial: { trialDays: 30, trialStartMode: 'FIRST_PUBLISH', trialUntil: null },
    owner: {
      name: 'Nikola Đorđević',
      email: 'nikola.djordjevic@uzorak.test',
      passwordSetAt: '2026-03-15T10:00:00.000Z',
    },
    venues: [
      {
        id: V1,
        name: 'Pekara Uzorak — centar',
        address: 'Njegoševa 42, Beograd',
        status: 'ACTIVE',
        soldTotal30d: 128,
        noShowRate30d: 0.313,
        noShowFlagged: true,
        noShowCount30d: 40,
        createdAt: '2026-03-14T10:00:00.000Z',
      },
      {
        id: V2,
        name: 'Pekara Uzorak — Zemun',
        address: 'Glavna 14, Beograd',
        status: 'ACTIVE',
        soldTotal30d: 45,
        noShowRate30d: 0.222,
        noShowFlagged: false,
        noShowCount30d: 10,
        createdAt: '2026-04-03T10:00:00.000Z',
      },
      {
        id: V3,
        name: 'Pekara Sunce',
        address: 'Njegoševa 8, Beograd',
        status: 'ONBOARDING',
        soldTotal30d: 51,
        noShowRate30d: 0.196,
        noShowFlagged: false,
        noShowCount30d: 10,
        createdAt: '2026-07-21T10:00:00.000Z',
      },
    ],
    ...overrides,
  };
  return { ...detail, pricing: { nextPeriod: NEXT_PERIOD, ...detail.pricing } };
}

function mockApi(detail: DetailWire) {
  apiFetchMock.mockImplementation(((path: string, options?: { method?: string }) => {
    if (options?.method === 'PATCH' || options?.method === 'POST') {
      return Promise.resolve(undefined as never);
    }
    const url = new URL(`http://test.local${path}`);
    if (url.pathname === `/admin/chains/${CH1}`) return Promise.resolve(detail as never);
    return Promise.reject(new Error(`unexpected ${path}`));
  }) as never);
}

function renderPage(state?: unknown) {
  return renderWithProviders(
    <Routes>
      <Route path="/admin/chains/:id" element={<AdminChainDetailPage />} />
      <Route path="/admin/venues" element={<div>LIST_STUB</div>} />
    </Routes>,
    { route: `/admin/chains/${CH1}`, state },
  );
}

describe('AdminChainDetailPage — header, KPI, banner', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi(makeDetail());
  });

  it('renders the breadcrumb, name, status + red-flag pills and the mono meta line', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Uzorak d.o.o.' })).toBeInTheDocument();
    const back = screen.getByRole('link', { name: /Svi lanci/ });
    expect(back).toHaveAttribute('href', '/admin/venues?tab=chains');
    // Chain pill + the two ACTIVE venue rows share the same i18n label.
    expect(screen.getAllByText('Aktivan').length).toBe(3);
    expect(screen.getByText('Crvena zastavica')).toBeInTheDocument();
    const joined = formatDate(new Date('2026-03-14T10:00:00.000Z'), 'sr');
    expect(
      screen.getByText(`PIB 108452391 · Matični 20887431 · U mreži od ${joined}`),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Uredi cenovnik' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Izmeni podatke' })).toBeInTheDocument();
  });

  it('the „Izmeni podatke" button opens the edit dialog prefilled from the chain', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    await userEvent.click(screen.getByRole('button', { name: 'Izmeni podatke' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Izmeni podatke lanca')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('PIB')).toHaveValue('108452391');
    expect(within(dialog).getByLabelText('Mejl za fakture (opciono)')).toHaveValue(
      'fakture@uzorak.test',
    );
  });

  it('renders the five KPI cards with breakdowns, rates and the invoice statement link', async () => {
    renderPage();
    const venuesLabel = await screen.findByText('Lokala');
    const venuesCard = venuesLabel.parentElement as HTMLElement;
    expect(within(venuesCard).getByText('3')).toBeInTheDocument();
    expect(within(venuesCard).getByText('2 aktivna · 1 u uvođenju')).toBeInTheDocument();

    const soldCard = screen.getByText('Prodato (30 dana)').parentElement as HTMLElement;
    expect(within(soldCard).getByText(fmtInt(224))).toBeInTheDocument();
    expect(within(soldCard).getByText('kesa')).toBeInTheDocument();

    const rateCard = screen.getByText('No-show lanca').parentElement as HTMLElement;
    expect(within(rateCard).getByText(fmtPct(0.268))).toBeInTheDocument();
    expect(within(rateCard).getByText('60 nepreuzeto')).toBeInTheDocument();

    const provenCard = screen.getByText('Dokazani lažni').parentElement as HTMLElement;
    expect(within(provenCard).getByText('1 / 2')).toBeInTheDocument();
    expect(within(provenCard).getByText('2 otvorena spora')).toBeInTheDocument();

    expect(screen.getByText(`Faktura ${monthLabel(new Date())}`)).toBeInTheDocument();
    expect(screen.getByText(fmtInt(11880))).toBeInTheDocument();
    const statement = screen.getByRole('link', { name: /Otvori statement/ });
    expect(statement.getAttribute('href')).toContain(`/admin/invoices?chainId=${CH1}`);
  });

  it('renders an em-dash when the invoice total is null', async () => {
    mockApi(
      makeDetail({
        kpi: { ...makeDetail().kpi, currentPeriodInvoiceTotal: null },
      }),
    );
    renderPage();
    const invoiceLabel = await screen.findByText(`Faktura ${monthLabel(new Date())}`);
    const card = invoiceLabel.parentElement as HTMLElement;
    expect(within(card).getByText('—')).toBeInTheDocument();
  });

  it('danger banner: full text with the second sentence ONLY at proven === 1', async () => {
    renderPage();
    expect(
      await screen.findByText(/Lanac je iznad granice od 25% zbog lokala/),
    ).toBeInTheDocument();
    expect(screen.getByText('Pekara Uzorak — centar', { selector: 'b' })).toBeInTheDocument();
    expect(
      screen.getByText(/Jedan dokazan lažan spor je već upisan; drugi znači raskid ugovora/),
    ).toBeInTheDocument();

    mockApi(makeDetail({ kpi: { ...makeDetail().kpi, disputesProvenFalse: 0 } }));
    renderPage();
    await screen.findAllByText(/Lanac je iznad granice od 25% zbog lokala/);
    // The remount above still shows one banner; the proven=0 render must not
    // contain a second copy of the termination sentence.
    expect(screen.getAllByText(/Jedan dokazan lažan spor je već upisan/).length).toBe(1);
  });

  it('hides the banner and red-flag pill when above25 is false', async () => {
    mockApi(
      makeDetail({
        redFlag: { above25: false, worstVenue: null },
        kpi: { ...makeDetail().kpi, noShowRate30d: 0.1, disputesProvenFalse: 0 },
      }),
    );
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    expect(screen.queryByText(/Lanac je iznad granice/)).not.toBeInTheDocument();
    expect(screen.queryByText('Crvena zastavica')).not.toBeInTheDocument();
  });
});

describe('AdminChainDetailPage — venues table + lifecycle', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi(makeDetail());
  });

  it('renders the venue rows, the mono meta line and the Ukupno lanac totals row', async () => {
    renderPage();
    expect(await screen.findByText('Lokali u lancu')).toBeInTheDocument();
    expect(screen.getByText('3 lokala · lokale dodaje vlasnik iz svog panela')).toBeInTheDocument();
    expect(screen.getByText('Pekara Uzorak — Zemun')).toBeInTheDocument();
    expect(screen.getByText('Glavna 14, Beograd')).toBeInTheDocument();
    const totals = screen.getByText('Ukupno lanac').closest('tr') as HTMLElement;
    expect(within(totals).getByText(fmtInt(224))).toBeInTheDocument();
    expect(within(totals).getByText(fmtPct(0.268))).toBeInTheDocument();
    // Lifecycle actions are the SAME shared component as the Lokali tab.
    expect(screen.getAllByRole('button', { name: 'Suspenduj lokal' }).length).toBe(3);
    expect(screen.getAllByRole('button', { name: 'Raskini ugovor' }).length).toBe(3);
  });

  it('suspend from the detail fires the venue lifecycle PATCH', async () => {
    renderPage();
    await screen.findByText('Pekara Uzorak — Zemun');
    const [suspendButton] = screen.getAllByRole('button', { name: 'Suspenduj lokal' });
    if (!suspendButton) throw new Error('no suspend button');
    await userEvent.click(suspendButton);
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(
      within(dialog).getByPlaceholderText('Napomena za internu evidenciju (obavezno)'),
      'No-show iznad granice',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Suspenduj lokal' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/venues/${V1}/suspend`, {
        method: 'PATCH',
        body: { reason: 'No-show iznad granice' },
      }),
    );
  });
});

describe('AdminChainDetailPage — price list', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi(makeDetail());
  });

  it('renders the pricing card with values and the valid-from caption', async () => {
    renderPage();
    expect(await screen.findByText('Cenovnik lanca')).toBeInTheDocument();
    const validFrom = formatDate(new Date('2026-03-01T00:00:00'), 'sr');
    expect(
      screen.getByText(`Važi od ${validFrom} · promena važi od sledeće fakture`),
    ).toBeInTheDocument();
  });

  it('pricing dialog: captions, history, next-invoice note and the PATCH body', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    await userEvent.click(screen.getByRole('button', { name: 'Uredi cenovnik' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Cenovnik · Uzorak d.o.o.')).toBeInTheDocument();
    expect(within(dialog).getByText(`trenutno ${fmtInt(40)} RSD`)).toBeInTheDocument();
    expect(within(dialog).getByText(`trenutno ${fmtInt(1000)} RSD`)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Fiksno' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // History from pricing.history — never hardcoded.
    expect(within(dialog).getByText('Istorija cenovnika')).toBeInTheDocument();
    expect(
      within(dialog).getByText(`od ${formatDate(new Date('2026-03-01T00:00:00'), 'sr')}`),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(`${fmtInt(40)} RSD po kesi · ${fmtInt(1000)} RSD po lokalu`),
    ).toBeInTheDocument();
    // The note names the next-invoice date (no pending → first of next month).
    expect(
      within(dialog).getByText(
        new RegExp(formatDate(firstOfNextMonth(), 'sr').replace('.', '\\.')),
      ),
    ).toBeInTheDocument();
    const bagInput = within(dialog).getByLabelText('Provizija po kesi');
    await userEvent.clear(bagInput);
    await userEvent.type(bagInput, '50');
    const monthlyInput = within(dialog).getByLabelText('Mesečna osnova po lokalu');
    await userEvent.clear(monthlyInput);
    await userEvent.type(monthlyInput, '1200');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sačuvaj cenovnik' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${CH1}/pricing`, {
        method: 'PATCH',
        body: { feeModel: 'FIXED', bagFee: 50, bagFeePercentBp: null, monthlyFeePerVenue: 1200 },
      }),
    );
  });

  it('switching to Procenat sends bp (12,5 → 1250) with a null bagFee', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    await userEvent.click(screen.getByRole('button', { name: 'Uredi cenovnik' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Procenat od cene kese' }));
    const bagInput = within(dialog).getByLabelText('Provizija po kesi');
    expect(bagInput).toHaveValue('');
    expect(within(dialog).getByRole('button', { name: 'Sačuvaj cenovnik' })).toBeDisabled();
    await userEvent.type(bagInput, '12,5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sačuvaj cenovnik' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${CH1}/pricing`, {
        method: 'PATCH',
        body: {
          feeModel: 'PERCENT',
          bagFee: null,
          bagFeePercentBp: 1250,
          monthlyFeePerVenue: 1000,
        },
      }),
    );
  });

  it("toggling Procenat → Fiksno restores the chain's CURRENT 50 RSD, never a default", async () => {
    mockApi(
      makeDetail({ pricing: { current: { ...FIXED_40, bagFee: 50 }, pending: null, history: [] } }),
    );
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    await userEvent.click(screen.getByRole('button', { name: 'Uredi cenovnik' }));
    const dialog = await screen.findByRole('dialog');
    const group = within(dialog).getByRole('group', { name: 'Model provizije' });
    await userEvent.click(within(group).getByRole('button', { name: 'Procenat od cene kese' }));
    expect(within(dialog).getByLabelText('Provizija po kesi')).toHaveValue('');
    expect(
      within(dialog).getByText('Unesi procenat od 0,01 do 100, najviše dve decimale.'),
    ).toBeInTheDocument();
    await userEvent.click(within(group).getByRole('button', { name: 'Fiksno' }));
    expect(within(dialog).getByLabelText('Provizija po kesi')).toHaveValue('50');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sačuvaj cenovnik' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${CH1}/pricing`, {
        method: 'PATCH',
        body: { feeModel: 'FIXED', bagFee: 50, bagFeePercentBp: null, monthlyFeePerVenue: 1000 },
      }),
    );
  });

  it('a PERCENT chain renders `12,5 %` on the card, the pending line and the history', async () => {
    mockApi(
      makeDetail({
        pricing: {
          current: PERCENT_12_5,
          pending: { ...FIXED_40, validFromPeriod: '2026-09' },
          history: [{ ...FIXED_40, validFromPeriod: '2026-09' }, PERCENT_12_5, FIXED_40],
        },
      }),
    );
    renderPage();
    expect(await screen.findByText('Cenovnik lanca')).toBeInTheDocument();
    // Card: value + unit styled separately; NEVER a raw bp or `NaN`.
    expect(screen.getByText('12,5')).toBeInTheDocument();
    expect(screen.queryByText(/1250/)).not.toBeInTheDocument();
    const pendingDate = formatDate(new Date('2026-09-01T00:00:00'), 'sr');
    expect(
      screen.getByText(
        `Zakazana promena od ${pendingDate}: ${fmtInt(40)} RSD / ${fmtInt(1000)} RSD`,
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Uredi cenovnik' }));
    const dialog = await screen.findByRole('dialog');
    // The dialog prefills from the PENDING row (FIXED 40) and captions the current percent.
    expect(within(dialog).getByRole('button', { name: 'Fiksno' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(dialog).getByLabelText('Provizija po kesi')).toHaveValue('40');
    expect(within(dialog).getByText('trenutno 12,5 %')).toBeInTheDocument();
    // Switching to Procenat seeds the CURRENT percent, not an empty field.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Procenat od cene kese' }));
    expect(within(dialog).getByLabelText('Provizija po kesi')).toHaveValue('12,5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Fiksno' }));
    expect(
      within(dialog).getByText(`12,5 % po kesi · ${fmtInt(1200)} RSD po lokalu`),
    ).toBeInTheDocument();
    expect(
      within(dialog).getAllByText(`${fmtInt(40)} RSD po kesi · ${fmtInt(1000)} RSD po lokalu`),
    ).toHaveLength(2);
  });

  it('a pending PERCENT row prefills the percent input with the locale decimal', async () => {
    const base = makeDetail();
    mockApi(makeDetail({ pricing: { ...base.pricing, pending: PERCENT_12_5 } }));
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    await userEvent.click(screen.getByRole('button', { name: 'Uredi cenovnik' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Procenat od cene kese' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(dialog).getByLabelText('Provizija po kesi')).toHaveValue('12,5');
  });

  it('prefills pending values and shows the scheduled-change line when a pending row exists', async () => {
    const base = makeDetail();
    mockApi(
      makeDetail({
        pricing: {
          ...base.pricing,
          pending: {
            ...FIXED_40,
            bagFee: 50,
            monthlyFeePerVenue: 1200,
            validFromPeriod: '2026-08',
          },
        },
      }),
    );
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    await userEvent.click(screen.getByRole('button', { name: 'Uredi cenovnik' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Provizija po kesi')).toHaveValue('50');
    expect(within(dialog).getByLabelText('Mesečna osnova po lokalu')).toHaveValue('1200');
    const pendingDate = formatDate(new Date('2026-08-01T00:00:00'), 'sr');
    expect(within(dialog).getByText(`Zakazana promena od ${pendingDate}`)).toBeInTheDocument();
  });
});

describe('AdminChainDetailPage — trial period', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi(makeDetail());
  });

  it('renders the read-only trial line (days · mode) with its „Podesi" action', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    expect(screen.getByText('Probni period')).toBeInTheDocument();
    expect(screen.getByText('30 dana · od prve objave')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Podesi' })).toBeInTheDocument();
  });

  it('shows the negotiated fixed date and the ACTIVATION mode when present', async () => {
    mockApi(
      makeDetail({
        trial: {
          trialDays: 0,
          trialStartMode: 'ACTIVATION',
          trialUntil: '2099-01-01T00:00:00.000Z',
        },
      }),
    );
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    const until = formatDate(new Date('2099-01-01T00:00:00.000Z'), 'sr');
    expect(screen.getByText(`besplatno do ${until} · od aktivacije`)).toBeInTheDocument();
  });

  it('trial dialog: edits days + mode and PATCHes /trial; bulk checkbox disabled without a date', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    await userEvent.click(screen.getByRole('button', { name: 'Podesi' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Probni period · Uzorak d.o.o.')).toBeInTheDocument();
    // No date → nothing to bulk-apply.
    expect(
      within(dialog).getByRole('checkbox', { name: /Primeni i na postojeće lokale/ }),
    ).toBeDisabled();

    const days = within(dialog).getByLabelText('Trajanje (dana)');
    expect(days).toHaveValue('30');
    await userEvent.clear(days);
    await userEvent.type(days, '60');
    await userEvent.click(within(dialog).getByRole('button', { name: 'od aktivacije lokala' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${CH1}/trial`, {
        method: 'PATCH',
        body: { trialDays: 60, trialStartMode: 'ACTIVATION', trialUntil: null },
      }),
    );
  });

  it('a future date enables the bulk checkbox and applyToExistingVenues rides the PATCH', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    await userEvent.click(screen.getByRole('button', { name: 'Podesi' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Do datuma' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Besplatno do' }));
    await screen.findByRole('grid');
    // The bound's own `min` (tomorrow) is always visible in the default month
    // without any calendar navigation — the picked value is asserted below.
    const { min } = trialDateBounds(new Date());
    await userEvent.click(dayButton(min));
    const checkbox = within(dialog).getByRole('checkbox', {
      name: /Primeni i na postojeće lokale/,
    });
    expect(checkbox).toBeEnabled();
    await userEvent.click(checkbox);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${CH1}/trial`, {
        method: 'PATCH',
        body: {
          // UNTIL mode always writes trialDays 0 (no-resurrection rule) even
          // though the chain's prior config had a nonzero day count.
          trialDays: 0,
          trialStartMode: 'FIRST_PUBLISH',
          trialUntil: new Date(`${min}T00:00:00`),
          applyToExistingVenues: true,
        },
      }),
    );
  });

  it('regression: a saved LOCAL-midnight fixed date prefills and resaves unchanged', async () => {
    // Same off-by-one guard as the venue dialog: the save is local midnight,
    // so the prefill must come from LOCAL date parts, never the UTC day.
    const localMidnight = new Date('2099-06-01T00:00:00');
    mockApi(
      makeDetail({
        trial: {
          trialDays: 30,
          trialStartMode: 'FIRST_PUBLISH',
          trialUntil: localMidnight.toISOString(),
        },
      }),
    );
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    await userEvent.click(screen.getByRole('button', { name: 'Podesi' }));
    const dialog = await screen.findByRole('dialog');
    const trigger = within(dialog).getByRole('button', {
      name: 'Besplatno do',
    });
    const fmt = new Intl.DateTimeFormat('sr-Latn-RS', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    expect(trigger).toHaveTextContent(fmt.format(localMidnight));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${CH1}/trial`, {
        method: 'PATCH',
        body: {
          // UNTIL mode always writes trialDays 0 (no-resurrection rule), even
          // though the fetched config carried a nonzero day count alongside it.
          trialDays: 0,
          trialStartMode: 'FIRST_PUBLISH',
          trialUntil: localMidnight,
        },
      }),
    );
  });

  it('rejects out-of-range days: „Sačuvaj" stays disabled at 366', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    await userEvent.click(screen.getByRole('button', { name: 'Podesi' }));
    const dialog = await screen.findByRole('dialog');
    const days = within(dialog).getByLabelText('Trajanje (dana)');
    await userEvent.clear(days);
    await userEvent.type(days, '366');
    expect(within(dialog).getByRole('button', { name: 'Sačuvaj' })).toBeDisabled();
  });
});

describe('AdminChainDetailPage — owner card + terminate + empty state', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi(makeDetail());
  });

  it('active owner: password-set line and „Pošalji reset lozinke" POST with confirmation', async () => {
    renderPage();
    expect(await screen.findByText('Vlasnik lanca')).toBeInTheDocument();
    expect(screen.getByText('Nikola Đorđević')).toBeInTheDocument();
    const setAt = formatDate(new Date('2026-03-15T10:00:00.000Z'), 'sr');
    expect(
      screen.getByText(`nikola.djordjevic@uzorak.test · lozinka postavljena ${setAt}`),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Pošalji pozivnicu ponovo' }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Pošalji reset lozinke' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${CH1}/send-password-reset`, {
        method: 'POST',
        body: {},
      }),
    );
    expect(await screen.findByText('E-pošta je poslata.')).toBeInTheDocument();
  });

  it('invited owner: invite line, resend POST and the 409 OWNER_ALREADY_ACTIVE message', async () => {
    const base = makeDetail();
    const invited = makeDetail({
      owner: { ...(base.owner as NonNullable<DetailWire['owner']>), passwordSetAt: null },
    });
    apiFetchMock.mockImplementation(((path: string, options?: { method?: string }) => {
      if (options?.method === 'POST') {
        return Promise.reject(new ApiError('OWNER_ALREADY_ACTIVE', 409));
      }
      const url = new URL(`http://test.local${path}`);
      if (url.pathname === `/admin/chains/${CH1}`) return Promise.resolve(invited as never);
      return Promise.reject(new Error(`unexpected ${path}`));
    }) as never);
    renderPage();
    expect(
      await screen.findByText(
        'nikola.djordjevic@uzorak.test · poziv poslat — lozinka nije postavljena',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pošalji reset lozinke' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Pošalji pozivnicu ponovo' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${CH1}/resend-invite`, {
        method: 'POST',
        body: {},
      }),
    );
    expect(
      await screen.findByText('Vlasnik je već postavio lozinku — koristi reset lozinke.'),
    ).toBeInTheDocument();
  });

  it('ownerless legacy chain: no owner card, terminate still available', async () => {
    mockApi(makeDetail({ owner: null }));
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    expect(screen.queryByText('Vlasnik lanca')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Raskini ceo lanac' })).toBeInTheDocument();
  });

  it('terminate chain: danger modal, mandatory reason, PATCH terminate', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    await userEvent.click(screen.getByRole('button', { name: 'Raskini ceo lanac' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Raskini ceo lanac?')).toBeInTheDocument();
    expect(within(dialog).getByText(/Svi lokali lanca se/)).toBeInTheDocument();
    // The API really cancels + notifies, so the row is back.
    expect(within(dialog).getByText(/kupci dobijaju obaveštenje bez strajka/)).toBeInTheDocument();
    expect(within(dialog).getByText('otkazuju', { selector: 'b' })).toBeInTheDocument();
    expect(
      within(dialog).queryByText('Aktivne rezervacije ostaju važeće do kraja prozora preuzimanja.'),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByText(/ne može poništiti/)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Raskini ceo lanac' });
    expect(confirm).toBeDisabled();
    await userEvent.type(
      within(dialog).getByPlaceholderText('Obrazloženje koje ide u ugovornu evidenciju (obavezno)'),
      'Dva dokazana lažna spora',
    );
    await userEvent.click(confirm);
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${CH1}/terminate`, {
        method: 'PATCH',
        body: { reason: 'Dva dokazana lažna spora' },
      }),
    );
  });

  it('empty state (invited owner): copy with the resend CTA', async () => {
    const base = makeDetail();
    mockApi(
      makeDetail({
        owner: { ...(base.owner as NonNullable<DetailWire['owner']>), passwordSetAt: null },
        venues: [],
        kpi: {
          ...base.kpi,
          venueCounts: { ACTIVE: 0, ONBOARDING: 0, SUSPENDED: 0, TERMINATED: 0 },
        },
        redFlag: { above25: false, worstVenue: null },
      }),
    );
    renderPage();
    expect(await screen.findByText('Lanac još nema lokale')).toBeInTheDocument();
    const created = formatDate(new Date('2026-03-14T10:00:00.000Z'), 'sr');
    expect(
      screen.getByText(
        `Uzorak d.o.o. je napravljen ${created}. Vlasnik nije postavio lozinku, pa ne može da doda lokale. Možeš poslati pozivnicu ponovo.`,
      ),
    ).toBeInTheDocument();
    // Rendered in the empty state AND on the owner card — at least one CTA.
    expect(
      screen.getAllByRole('button', { name: 'Pošalji pozivnicu ponovo' }).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('empty state (active owner): no invite sentence, no resend CTA', async () => {
    const base = makeDetail();
    mockApi(
      makeDetail({
        venues: [],
        kpi: {
          ...base.kpi,
          venueCounts: { ACTIVE: 0, ONBOARDING: 0, SUSPENDED: 0, TERMINATED: 0 },
        },
        redFlag: { above25: false, worstVenue: null },
      }),
    );
    renderPage();
    expect(await screen.findByText('Lanac još nema lokale')).toBeInTheDocument();
    const created = formatDate(new Date('2026-03-14T10:00:00.000Z'), 'sr');
    expect(
      screen.getByText(
        `Uzorak d.o.o. je napravljen ${created}. Vlasnik još nije dodao nijedan lokal.`,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Pošalji pozivnicu ponovo' }),
    ).not.toBeInTheDocument();
  });
});

describe('AdminChainDetailPage — chain logo', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    uploadMock.mockReset();
    mockApi(makeDetail());
  });

  it('renders the 44px logo image and the Ukloni logo action when logoUrl is present', async () => {
    const base = makeDetail();
    mockApi(makeDetail({ chain: { ...base.chain, logoUrl: 'https://cdn.test/logo.png' } }));
    renderPage();
    const logo = await screen.findByRole('img', { name: 'Logo lanca Uzorak d.o.o.' });
    expect(logo).toHaveAttribute('src', 'https://cdn.test/logo.png');
    expect(screen.getByRole('button', { name: 'Ukloni logo' })).toBeInTheDocument();
  });

  it('renders the muted placeholder tile and NO Ukloni logo when logoUrl is null', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    expect(screen.getByRole('img', { name: 'Bez logotipa' })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Logo lanca Uzorak d.o.o.' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ukloni logo' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Promeni logo')).toBeInTheDocument();
  });

  it('Promeni logo uploads through the shared helper and PATCHes the verified key', async () => {
    uploadMock.mockResolvedValue('chain-logos/ch1/logo-2.webp');
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    const file = new File(['logo'], 'logo.webp', { type: 'image/webp' });
    await userEvent.upload(screen.getByLabelText('Promeni logo'), file);
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${CH1}/logo`, {
        method: 'PATCH',
        body: { logoKey: 'chain-logos/ch1/logo-2.webp' },
      }),
    );
    expect(uploadMock).toHaveBeenCalledWith(`/admin/chains/${CH1}/logo-upload`, file);
  });

  it('Ukloni logo PATCHes logoKey null', async () => {
    const base = makeDetail();
    mockApi(makeDetail({ chain: { ...base.chain, logoUrl: 'https://cdn.test/logo.png' } }));
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    await userEvent.click(screen.getByRole('button', { name: 'Ukloni logo' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/chains/${CH1}/logo`, {
        method: 'PATCH',
        body: { logoKey: null },
      }),
    );
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it('renders the non-blocking retry note when the dialog handed over a failed upload', async () => {
    renderPage({ logoUploadFailed: true });
    expect(
      await screen.findByText('Logo nije otpremljen — pokušaj ponovo sa stranice lanca.'),
    ).toBeInTheDocument();
  });
});
