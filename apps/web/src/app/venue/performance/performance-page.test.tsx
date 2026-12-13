import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { Outlet, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { renderWithProviders } from '../../../test/render';
import { PerformancePage, PerformanceRoute } from './performance-page';

vi.mock('../../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const CHAIN_ID = '0192f0c0-0000-7000-8000-0000000000c1';
const GOOD_ID = '0192f0c0-0000-7000-8000-0000000000a1';
const WEAK_ID = '0192f0c0-0000-7000-8000-0000000000a2';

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

const emptyWindow = { published: 0, sold: 0, revenue: 0, sellThroughRate: null };

const response = {
  window: {
    start: '2026-07-05',
    end: '2026-08-03',
    prevStart: '2026-06-05',
    prevEnd: '2026-07-04',
  },
  totals: {
    published: 40,
    sold: 18,
    revenue: 8600,
    sellThroughRate: 0.45,
    co2eSavedKg: 48.6,
    previous: { published: 20, sold: 10, revenue: 5000, sellThroughRate: 0.5 },
    deltas: { sold: 0.8, revenue: 0.72, sellThroughPp: -0.05 },
  },
  locations: { active: 2, total: 3 },
  venues: [
    {
      venueId: WEAK_ID,
      name: 'Vračar',
      published: 20,
      sold: 4,
      revenue: 1600,
      sellThroughRate: 0.2,
      noShowRate: null,
      diffFromChainPp: -0.25,
      status: 'NEEDS_ATTENTION' as const,
      previous: emptyWindow,
      deltas: { sold: null, revenue: null, sellThroughPp: null },
    },
    {
      venueId: GOOD_ID,
      name: 'Novi Beograd',
      published: 20,
      sold: 14,
      revenue: 7000,
      sellThroughRate: 0.7,
      noShowRate: 1 / 15,
      diffFromChainPp: 0.25,
      status: 'EXCELLENT' as const,
      previous: { published: 20, sold: 10, revenue: 5000, sellThroughRate: 0.5 },
      deltas: { sold: 0.4, revenue: 0.4, sellThroughPp: 0.2 },
    },
    {
      venueId: '0192f0c0-0000-7000-8000-0000000000a3',
      name: 'Mali lokal',
      published: 0,
      sold: 0,
      revenue: 0,
      sellThroughRate: null,
      noShowRate: null,
      diffFromChainPp: null,
      status: null,
      previous: emptyWindow,
      deltas: { sold: null, revenue: null, sellThroughPp: null },
    },
  ],
  alerts: [
    {
      kind: 'SELL_THROUGH_BELOW_CHAIN' as const,
      venueId: WEAK_ID,
      venueName: 'Vračar',
      severity: 'danger' as const,
      value: -0.25,
      current: 0.2,
      baseline: 0.45,
    },
  ],
  trend: [
    { date: '2026-07-05', published: 20, sold: 14, revenue: 7000 },
    { date: '2026-07-06', published: 20, sold: 4, revenue: 1600 },
  ],
};

/** Same shape, but a chain with zero venues (fresh chain — no data at all). */
const emptyChainResponse = {
  window: response.window,
  totals: {
    published: 0,
    sold: 0,
    revenue: 0,
    sellThroughRate: null,
    co2eSavedKg: 0,
    previous: emptyWindow,
    deltas: { sold: null, revenue: null, sellThroughPp: null },
  },
  locations: { active: 0, total: 0 },
  venues: [],
  alerts: [],
  trend: [],
};

beforeEach(() => {
  apiFetchMock.mockReset();
  apiFetchMock.mockImplementation((path: string) => {
    if (path.startsWith(`/chains/${CHAIN_ID}/performance/venues/`)) {
      return Promise.resolve({ trend: response.trend });
    }
    if (path.startsWith(`/chains/${CHAIN_ID}/performance`)) {
      return Promise.resolve(response);
    }
    return Promise.resolve(undefined);
  });
});

describe('PerformancePage', () => {
  it('renders KPIs, alerts and the venue table; no-data venues show — not 0%', async () => {
    const { container } = renderWithProviders(<PerformancePage me={me} />);

    expect(await screen.findByText('Performanse lanca')).toBeInTheDocument();
    // KPI revenue (sr-Latn groups with a dot).
    expect(await screen.findByText('8.600')).toBeInTheDocument();
    // Locations KPI: active of total.
    expect(screen.getByText('od 3 ukupno')).toBeInTheDocument();
    // Alert row is actionable and names the venue.
    expect(screen.getByText(/Vračar · prodaja/)).toBeInTheDocument();
    // The zero-data venue renders — (three times: sell-through, diff, status), never "0%".
    const row = screen.getByText('Mali lokal').closest('tr');
    expect(row).not.toBeNull();
    expect(row?.textContent).not.toContain('0%');

    expect(await axe(container)).toHaveNoViolations();
  });

  it('sorts by revenue desc by default; clicking a header re-sorts', async () => {
    renderWithProviders(<PerformancePage me={me} />);
    await screen.findByText('Novi Beograd');

    const cells = screen.getAllByRole('row').map((tableRow) => tableRow.textContent ?? '');
    const dataRows = cells.filter((text) => /Beograd|Vračar|Mali/.test(text));
    expect(dataRows[0]).toContain('Novi Beograd'); // 7.000 RSD first

    await userEvent.click(screen.getByRole('button', { name: /Prodato %/ }));
    const resorted = screen
      .getAllByRole('row')
      .map((tableRow) => tableRow.textContent ?? '')
      .filter((text) => /Beograd|Vračar|Mali/.test(text));
    expect(resorted[0]).toContain('Novi Beograd'); // 70% first, null last
    expect(resorted[2]).toContain('Mali lokal');
  });

  it('„Samo traži pažnju" filter narrows the table', async () => {
    renderWithProviders(<PerformancePage me={me} />);
    await screen.findByText('Novi Beograd');

    await userEvent.click(screen.getByRole('button', { name: 'Samo traži pažnju' }));
    expect(screen.queryByText('Novi Beograd')).not.toBeInTheDocument();
    expect(screen.getByText('Vračar')).toBeInTheDocument();
  });

  it('clicking an alert opens the venue detail dialog with the lazy trend', async () => {
    renderWithProviders(<PerformancePage me={me} />);
    await screen.findByText(/Vračar · prodaja/);

    await userEvent.click(screen.getByRole('button', { name: /Pogledaj lokal/ }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Otvori u Pregledu')).toBeInTheDocument();
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/chains/${CHAIN_ID}/performance/venues/${WEAK_ID}`),
      ),
    );
  });

  it('a chain with zero venues shows the empty-chain message, not KPIs or a table', async () => {
    apiFetchMock.mockReset();
    apiFetchMock.mockImplementation((path: string) => {
      if (path.startsWith(`/chains/${CHAIN_ID}/performance`)) {
        return Promise.resolve(emptyChainResponse);
      }
      return Promise.resolve(undefined);
    });
    renderWithProviders(<PerformancePage me={me} />);

    expect(
      await screen.findByText(
        'Lanac još nema lokala — kada dodaš prvi lokal, ovde će se pojaviti performanse.',
      ),
    ).toBeInTheDocument();
    // No KPI numbers, no venue table, no alerts card — none of the section chrome renders.
    expect(screen.queryByText('Spasen prihod')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText('Traži pažnju')).not.toBeInTheDocument();
  });

  it('while loading, the alerts card skeletons (no „Nema signala") and KPIs show —', async () => {
    apiFetchMock.mockReset();
    apiFetchMock.mockImplementation(() => new Promise(() => {}));
    renderWithProviders(<PerformancePage me={me} />);

    await screen.findByText('Performanse lanca');
    expect(screen.queryByText(/Nema signala/)).not.toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4);
  });
});

describe('PerformanceAlerts — capped list', () => {
  const problem = (i: number) => ({
    kind: 'SELL_THROUGH_BELOW_CHAIN' as const,
    venueId: `0192f0c0-0000-7000-8000-00000000b${i}1`,
    venueName: `Problematičan ${i}`,
    severity: 'danger' as const,
    value: -0.1,
    current: 0.2,
    baseline: 0.3,
  });
  const positive = {
    kind: 'TOP_PERFORMER' as const,
    venueId: '0192f0c0-0000-7000-8000-0000000000f1',
    venueName: 'Šampion',
    severity: 'positive' as const,
    value: 0,
    current: 0.9,
    baseline: null,
  };

  function mockAlerts(alerts: unknown[]) {
    apiFetchMock.mockReset();
    apiFetchMock.mockImplementation((path: string) => {
      if (path.startsWith(`/chains/${CHAIN_ID}/performance`)) {
        return Promise.resolve({ ...response, alerts });
      }
      return Promise.resolve(undefined);
    });
  }

  it('caps at six problems, keeps the pinned positive visible, and expands/collapses in place', async () => {
    const problems = Array.from({ length: 8 }, (_, i) => problem(i));
    mockAlerts([...problems, positive]);
    renderWithProviders(<PerformancePage me={me} />);

    await screen.findByText(/Problematičan 0/);
    expect(screen.getAllByRole('listitem')).toHaveLength(7); // 6 problems + the pinned positive
    expect(screen.getByText(/Šampion/)).toBeInTheDocument();
    // Header badge stays truthful to the full problem count while collapsed.
    expect(screen.getByText('8')).toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: 'Prikaži još 2' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(toggle);
    expect(screen.getAllByRole('listitem')).toHaveLength(9);
    const collapseButton = screen.getByRole('button', { name: 'Prikaži manje' });
    expect(collapseButton).toHaveAttribute('aria-expanded', 'true');

    await userEvent.click(collapseButton);
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
    expect(screen.getByRole('button', { name: 'Prikaži još 2' })).toBeInTheDocument();
  });

  it('renders no expander when the alert list is short', async () => {
    mockAlerts([problem(0), problem(1), positive]);
    renderWithProviders(<PerformancePage me={me} />);

    await screen.findByText(/Problematičan 0/);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /Prikaži/ })).not.toBeInTheDocument();
  });
});

/** Nav hides the entry for non-CHAIN_OWNER, but the route itself must gate too. */
describe('PerformanceRoute — role gate', () => {
  it('a VENUE_OWNER is bounced to /venue instead of seeing Performanse', async () => {
    const venueOwnerMe = { ...me, role: 'VENUE_OWNER' as const };
    renderWithProviders(
      <Routes>
        <Route element={<Outlet context={{ venues: [], activeVenueId: '', me: venueOwnerMe }} />}>
          <Route path="/venue" element={<p>Overview stub</p>} />
          <Route path="/venue/performance" element={<PerformanceRoute />} />
        </Route>
      </Routes>,
      { route: '/venue/performance' },
    );

    expect(await screen.findByText('Overview stub')).toBeInTheDocument();
    expect(screen.queryByText('Performanse lanca')).not.toBeInTheDocument();
  });
});
