import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { renderWithProviders } from '../../test/render';
import { AdminOverviewPage } from './overview-page';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const venue = {
  disputesVenueFavour: 0,
};

const METRICS = {
  networkNoShowRate: 0.072,
  redFlagCount: 2,
  venues: [
    {
      ...venue,
      venueId: '0192f0c0-0000-7000-8000-0000000000a1',
      name: 'Pekara Uzorak — Njegoševa 42',
      chainName: 'Uzorak d.o.o.',
      status: 'ACTIVE',
      soldTotal: 128,
      noShowCount: 40,
      noShowRate: 0.313,
      redFlag: true,
      disputesOpen: 2,
      disputesProvenFalse: 1,
      reliabilityScore: 0.84,
      rating: { avg: 4.1, count: 63 },
    },
    {
      ...venue,
      venueId: '0192f0c0-0000-7000-8000-0000000000a2',
      name: 'Mlekara Proba — Makenzijeva 18',
      chainName: 'Mlekara Proba a.d.',
      status: 'ACTIVE',
      soldTotal: 96,
      noShowCount: 26,
      noShowRate: 0.271,
      redFlag: true,
      disputesOpen: 1,
      disputesProvenFalse: 0,
      reliabilityScore: 0.71,
      rating: { avg: 4.3, count: 48 },
    },
    {
      ...venue,
      venueId: '0192f0c0-0000-7000-8000-0000000000a3',
      name: 'Restoran Kalemegdan — Uzun Mirkova 3',
      chainName: '',
      status: 'ACTIVE',
      soldTotal: 2960,
      noShowCount: 163,
      noShowRate: 0.055,
      redFlag: false,
      disputesOpen: 0,
      disputesProvenFalse: 0,
      reliabilityScore: 0.19,
      rating: { avg: 4.4, count: 211 },
    },
    {
      ...venue,
      venueId: '0192f0c0-0000-7000-8000-0000000000a4',
      name: 'Pekara Sunce — Njegoševa 8',
      chainName: 'Uzorak d.o.o.',
      status: 'ONBOARDING',
      soldTotal: 0,
      noShowCount: 0,
      noShowRate: null,
      redFlag: false,
      disputesOpen: 0,
      disputesProvenFalse: 0,
      reliabilityScore: null,
      rating: null,
    },
  ],
};

/** Badge envelope (`?filter=open&pageSize=1`) — the CTA only reads `openCount`. */
const OPEN_DISPUTES = {
  items: [
    {
      id: '0192f0c0-0000-7000-8000-0000000000d1',
      reservationId: '0192f0c0-0000-7000-8000-0000000000e1',
      code: 'SP-00D1',
      venue: { id: '0192f0c0-0000-7000-8000-0000000000a1', name: 'A', address: 'B' },
      buyerName: 'Ana Anić',
      buyerPhoneMasked: '+3816•••••12',
      reservationDate: '2026-07-24',
      windowStartUtc: '2026-07-24T17:30:00.000Z',
      windowEndUtc: '2026-07-24T18:30:00.000Z',
      decisionDeadlineUtc: '2026-07-26T10:00:00.000Z',
      openedAt: '2026-07-25T10:00:00.000Z',
      status: 'OPEN',
    },
  ],
  total: 3,
  openCount: 3,
  allCount: 5,
  overdueCount: 1,
  page: 1,
  pageSize: 1,
};

function mockApi(metrics: unknown = METRICS, disputes: unknown = OPEN_DISPUTES) {
  apiFetchMock.mockImplementation((path: string) => {
    if (path === '/admin/metrics') {
      return metrics instanceof Error ? Promise.reject(metrics) : Promise.resolve(metrics as never);
    }
    if (path === '/admin/disputes?filter=open&pageSize=1') {
      return Promise.resolve(disputes as never);
    }
    return Promise.reject(new Error(`unexpected ${path}`));
  });
}

describe('AdminOverviewPage (anti-fraud overview)', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi();
  });

  it('renders the header with the mono subtitle and the Otvori sporove button with the open count', async () => {
    renderWithProviders(<AdminOverviewPage />);
    expect(await screen.findByRole('heading', { name: 'Pregled' })).toBeInTheDocument();
    expect(screen.getByText('Anti-fraud tabla · poslednjih 30 dana')).toBeInTheDocument();
    const cta = await screen.findByRole('link', { name: /Otvori sporove/ });
    expect(cta).toHaveAttribute('href', '/admin/disputes');
    expect(within(cta).getByText('3')).toBeInTheDocument();
  });

  it('renders the three stat cards with sr number formats', async () => {
    renderWithProviders(<AdminOverviewPage />);
    expect(await screen.findByText('7,2%')).toBeInTheDocument();
    // Sums over venues, sr thousands separator is the dot.
    expect(screen.getByText('229 nepreuzeto od 3.184 kese')).toBeInTheDocument();
    expect(screen.getByText('Lokala u mreži')).toBeInTheDocument();
    // Only non-zero status groups, sr plural (3 → few).
    expect(screen.getByText('3 aktivna · 1 u uvođenju')).toBeInTheDocument();
    expect(screen.getByText('Crvene zastavice')).toBeInTheDocument();
    expect(screen.getByText('lokala iznad granice od 25%')).toBeInTheDocument();
  });

  it('renders the danger banner with sr plural copy for two flagged venues', async () => {
    renderWithProviders(<AdminOverviewPage />);
    expect(
      await screen.findByText('Dva lokala su prešla granicu od 25% nepreuzimanja'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Granica pokreće proveru/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pogledaj sporove ↗' })).toHaveAttribute(
      'href',
      '/admin/disputes',
    );
  });

  it('renders the singular banner copy for one flagged venue', async () => {
    mockApi({ ...METRICS, redFlagCount: 1 });
    renderWithProviders(<AdminOverviewPage />);
    expect(
      await screen.findByText('Jedan lokal je prešao granicu od 25% nepreuzimanja'),
    ).toBeInTheDocument();
  });

  it('renders the suspicion table: red-flag rows bold danger, muted counts, sr decimals', async () => {
    renderWithProviders(<AdminOverviewPage />);
    expect(await screen.findByText('Lokali po sumnji')).toBeInTheDocument();
    expect(screen.getByText('4 lokala · najgori prvi')).toBeInTheDocument();

    // Red-flag rate: "31,3% (40)" — value bold danger, count stays muted.
    const rate = screen.getByText('31,3%');
    expect(rate).toHaveClass('text-danger-ink');
    expect(rate).toHaveClass('font-bold');
    expect(within(rate).getByText('(40)')).toHaveClass('text-muted');
    // Non-flag rate is not danger.
    expect(screen.getByText('5,5%')).not.toHaveClass('text-danger-ink');

    // Proven false: "1 / 2 otvorena" (proven red bold) and "— / 1 otvoren" (all muted).
    expect(screen.getByText('/ 2 otvorena')).toBeInTheDocument();
    expect(screen.getByText('/ 1 otvoren')).toBeInTheDocument();

    // Score + rating with sr comma decimals.
    expect(screen.getByText('0,84')).toBeInTheDocument();
    expect(screen.getByText('4,1')).toBeInTheDocument();
    expect(screen.getByText('(63)')).toBeInTheDocument();

    // Chainless venue gets the i18n subtitle; statuses go through i18n.
    expect(screen.getByText('samostalan lokal')).toBeInTheDocument();
    expect(screen.getByText('Uvođenje')).toBeInTheDocument();
    expect(screen.getAllByText('Aktivan').length).toBe(3);

    // The no-data row renders em-dashes, never zeros.
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4);

    // Numbered pagination range label is always visible.
    expect(screen.getByText('1–4 od 4 · 12 po strani')).toBeInTheDocument();
  });

  it('renders the empty state when there are no venues', async () => {
    mockApi(
      { networkNoShowRate: null, redFlagCount: 0, venues: [] },
      { ...OPEN_DISPUTES, items: [], total: 0, openCount: 0, allCount: 0, overdueCount: 0 },
    );
    renderWithProviders(<AdminOverviewPage />);
    expect(await screen.findByText('Još nema lokala u mreži')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Kada dodaš prvi lanac i njegov lokal, ovde se pojavljuje tabela sumnje sa no-show procentom po lokalu.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Dodaj lanac/ })).toHaveAttribute(
      'href',
      '/admin/venues',
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('renders the honest error state on failure', async () => {
    mockApi(new Error('boom'));
    renderWithProviders(<AdminOverviewPage />);
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Ne mogu da učitam metrike'),
    );
  });
});
