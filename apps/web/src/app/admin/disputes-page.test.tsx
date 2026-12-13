import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { formatDate, formatTime } from '../../lib/format';
import { renderWithProviders } from '../../test/render';
import { AdminDisputesPage } from './disputes-page';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const HOUR = 3_600_000;
const MINUTE = 60_000;

/** ISO instant offset from the real now — keeps SLA math deterministic without fake timers. */
function iso(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

const VENUE = {
  id: '0192f0c0-0000-7000-8000-0000000000a1',
  name: 'Pekara Uzorak',
  address: 'Njegoševa 42',
};

interface WireItem {
  id: string;
  reservationId: string;
  code: string;
  venue: typeof VENUE;
  buyerName: string;
  buyerPhoneMasked: string;
  reservationDate: string;
  windowStartUtc: string;
  windowEndUtc: string;
  decisionDeadlineUtc: string | null;
  openedAt: string;
  status: string;
}

function makeItems(): WireItem[] {
  const base = {
    venue: VENUE,
    reservationDate: '2026-07-24',
    windowStartUtc: '2026-07-24T17:30:00.000Z',
    windowEndUtc: '2026-07-24T18:30:00.000Z',
    openedAt: iso(-30 * HOUR),
  };
  return [
    {
      ...base,
      id: '0192f0c0-0000-7000-8000-0000000000d1',
      reservationId: '0192f0c0-0000-7000-8000-0000000000e1',
      code: 'SP-4127',
      buyerName: 'Ana Anić',
      buyerPhoneMasked: '+3816•••••12',
      // 30s of slack keeps the floor at exactly 4h while the test runs.
      decisionDeadlineUtc: iso(-(4 * HOUR + 30_000)),
      status: 'OPEN',
    },
    {
      ...base,
      id: '0192f0c0-0000-7000-8000-0000000000d2',
      reservationId: '0192f0c0-0000-7000-8000-0000000000e2',
      code: 'SP-4131',
      buyerName: 'Bojan Bojanić',
      buyerPhoneMasked: '+3816•••••47',
      decisionDeadlineUtc: iso(7 * HOUR + 40 * MINUTE + 30_000),
      status: 'OPEN',
    },
    {
      ...base,
      id: '0192f0c0-0000-7000-8000-0000000000d3',
      reservationId: '0192f0c0-0000-7000-8000-0000000000e3',
      code: 'SP-4136',
      buyerName: 'Jelena Petrović',
      buyerPhoneMasked: '+3816•••••03',
      decisionDeadlineUtc: iso(22 * HOUR + 15 * MINUTE + 30_000),
      status: 'OPEN',
    },
    {
      ...base,
      id: '0192f0c0-0000-7000-8000-0000000000d4',
      reservationId: '0192f0c0-0000-7000-8000-0000000000e4',
      code: 'SP-4109',
      buyerName: 'Miloš Ilić',
      buyerPhoneMasked: '+3816•••••88',
      decisionDeadlineUtc: null,
      status: 'RESOLVED_BUYER',
    },
    {
      ...base,
      id: '0192f0c0-0000-7000-8000-0000000000d5',
      reservationId: '0192f0c0-0000-7000-8000-0000000000e5',
      code: 'SP-4102',
      buyerName: 'Sara Nikolić',
      buyerPhoneMasked: '+3816•••••21',
      decisionDeadlineUtc: iso(-40 * HOUR),
      status: 'RESOLVED_VENUE',
    },
    {
      ...base,
      id: '0192f0c0-0000-7000-8000-0000000000d6',
      reservationId: '0192f0c0-0000-7000-8000-0000000000e6',
      code: 'SP-4098',
      buyerName: 'Nikola Đorđević',
      buyerPhoneMasked: '+3816•••••55',
      decisionDeadlineUtc: null,
      status: 'AUTO_RESOLVED_BUYER',
    },
  ];
}

interface Envelope {
  items: WireItem[];
  total: number;
  openCount: number;
  allCount: number;
  overdueCount: number;
  page: number;
  pageSize: number;
}

function makeEnvelopes(overrides: Partial<Envelope> = {}): { open: Envelope; all: Envelope } {
  const items = makeItems();
  const openItems = items.filter((item) => item.status === 'OPEN');
  const open: Envelope = {
    items: openItems,
    total: openItems.length,
    openCount: openItems.length,
    allCount: 28,
    overdueCount: 1,
    page: 1,
    pageSize: 12,
    ...overrides,
  };
  const all: Envelope = { ...open, items, total: 28, ...overrides };
  return { open, all };
}

function mockApi({ open, all }: { open: Envelope; all: Envelope }) {
  apiFetchMock.mockImplementation((path: string) => {
    const url = new URL(`http://test.local${path}`);
    if (url.pathname === '/admin/disputes') {
      if (url.searchParams.get('pageSize') === '1') {
        return Promise.resolve({ ...open, items: open.items.slice(0, 1), pageSize: 1 } as never);
      }
      const filter = url.searchParams.get('filter') ?? 'open';
      return Promise.resolve((filter === 'all' ? all : open) as never);
    }
    return Promise.reject(new Error(`unexpected ${path}`));
  });
}

function renderPage(route = '/admin/disputes') {
  return renderWithProviders(
    <Routes>
      <Route path="/admin/disputes" element={<AdminDisputesPage />} />
      <Route path="/admin/disputes/:id" element={<div>DETAIL_STUB</div>} />
    </Routes>,
    { route },
  );
}

describe('AdminDisputesPage (disputes list)', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi(makeEnvelopes());
  });

  it('renders the heading with the sr plural subtitle and both filter pills with counts', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Sporovi' })).toBeInTheDocument();
    expect(await screen.findByText('3 otvorena · 1 prekoračen rok')).toBeInTheDocument();
    const openPill = screen.getByRole('button', { name: /Otvoreni/ });
    expect(within(openPill).getByText('3')).toBeInTheDocument();
    const allPill = screen.getByRole('button', { name: /Svi/ });
    expect(within(allPill).getByText('28')).toBeInTheDocument();
  });

  it('renders the subtitle without the overdue part when overdueCount is 0 and with few-plural at 2', async () => {
    mockApi(makeEnvelopes({ overdueCount: 0 }));
    renderPage();
    expect(await screen.findByText('3 otvorena')).toBeInTheDocument();
    expect(screen.queryByText(/prekoračen rok/)).not.toBeInTheDocument();

    mockApi(makeEnvelopes({ overdueCount: 2 }));
    renderPage();
    expect(await screen.findByText('3 otvorena · 2 prekoračena roka')).toBeInTheDocument();
  });

  it('renders the subtitle „nema otvorenih" when openCount is 0 (filter=all keeps the table)', async () => {
    const { all } = makeEnvelopes({ openCount: 0, overdueCount: 0 });
    mockApi({ open: { ...all, items: [], total: 0 }, all });
    renderPage('/admin/disputes?filter=all');
    expect(await screen.findByText('nema otvorenih')).toBeInTheDocument();
  });

  it('renders rows: SP- codes (open = primary-text, resolved = muted), masked phones, date + window, SLA pills, i18n statuses', async () => {
    renderPage('/admin/disputes?filter=all');
    // Codes come from the API — never derived client-side.
    const openCode = await screen.findByText('SP-4127');
    expect(openCode).toHaveClass('text-primary-text');
    const resolvedCode = screen.getByText('SP-4109');
    expect(resolvedCode).toHaveClass('text-muted');

    expect(screen.getByText('+3816•••••12')).toBeInTheDocument();
    const dateText = formatDate(new Date('2026-07-24T00:00:00'), 'sr');
    expect(screen.getAllByText(dateText).length).toBe(6);
    const windowText = `${formatTime(new Date('2026-07-24T17:30:00.000Z'), 'sr')} – ${formatTime(new Date('2026-07-24T18:30:00.000Z'), 'sr')}`;
    expect(screen.getAllByText(windowText).length).toBe(6);

    // SLA pill variants: overdue / warning (<8h) / neutral.
    expect(screen.getByText('prekoračeno 4 č')).toBeInTheDocument();
    expect(screen.getByText('ostalo 7 č 40 min')).toBeInTheDocument();
    expect(screen.getByText('ostalo 22 č 15 min')).toBeInTheDocument();
    // Resolved rows show an em-dash even when a deadline exists.
    expect(screen.getAllByText('—').length).toBe(3);

    // Status pills through i18n — no raw enums anywhere.
    expect(screen.getAllByText('Otvoren').length).toBe(3);
    expect(screen.getByText('Rešen — kupac')).toBeInTheDocument();
    expect(screen.getByText('Rešen — lokal')).toBeInTheDocument();
    expect(screen.getByText('Automatski rešen')).toBeInTheDocument();
    expect(screen.queryByText('OPEN')).not.toBeInTheDocument();
    expect(screen.queryByText('RESOLVED_BUYER')).not.toBeInTheDocument();
  });

  it('renders the numbered pagination range label from the server envelope', async () => {
    renderPage();
    expect(await screen.findByText('1–3 od 3 · 12 po strani')).toBeInTheDocument();
  });

  it('switching the filter pill hits the server with filter=all and resets the page to 1', async () => {
    renderPage('/admin/disputes?filter=all&page=2');
    await screen.findByText('SP-4127');
    expect(apiFetchMock).toHaveBeenCalledWith('/admin/disputes?filter=all&page=2&pageSize=12');
    await userEvent.click(screen.getByRole('button', { name: /Otvoreni/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith('/admin/disputes?filter=open&page=1&pageSize=12'),
    );
  });

  it('„Otvori najstariji spor" links to the oldest open dispute detail', async () => {
    renderPage();
    const cta = await screen.findByRole('link', { name: /Otvori najstariji spor/ });
    await userEvent.click(cta);
    expect(await screen.findByText('DETAIL_STUB')).toBeInTheDocument();
  });

  it('hides „Otvori najstariji spor" when there are no open disputes', async () => {
    const { all } = makeEnvelopes({ openCount: 0, overdueCount: 0 });
    mockApi({ open: { ...all, items: [], total: 0 }, all });
    renderPage('/admin/disputes?filter=all');
    await screen.findByText('SP-4127');
    expect(screen.queryByText('Otvori najstariji spor')).not.toBeInTheDocument();
  });

  it('navigates to the detail when a row is clicked (Kod cell is a real link)', async () => {
    renderPage();
    const code = await screen.findByText('SP-4127');
    expect(code.closest('a')).toHaveAttribute(
      'href',
      expect.stringContaining('/admin/disputes/0192f0c0-0000-7000-8000-0000000000d1'),
    );
    const venueCell = screen.getAllByText('Pekara Uzorak')[0];
    if (!venueCell) throw new Error('no venue cell rendered');
    await userEvent.click(venueCell);
    expect(await screen.findByText('DETAIL_STUB')).toBeInTheDocument();
  });

  it('renders the success empty state on filter=open with zero open disputes and jumps to filter=all', async () => {
    const envelopes = makeEnvelopes({ openCount: 0, overdueCount: 0 });
    mockApi({ open: { ...envelopes.open, items: [], total: 0 }, all: envelopes.all });
    renderPage();
    expect(await screen.findByText('Nema otvorenih sporova')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Svi prijavljeni sporovi su rešeni. Novi spor stiže kada kupac prijavi da je platio kesu označenu kao nedolazak.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const showAll = screen.getByRole('button', { name: /Prikaži sve sporove/ });
    expect(within(showAll).getByText('28')).toBeInTheDocument();
    await userEvent.click(showAll);
    expect(await screen.findByText('SP-4109')).toBeInTheDocument();
  });

  it('renders the honest error state on failure', async () => {
    apiFetchMock.mockImplementation(() => Promise.reject(new Error('boom')));
    renderPage();
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Ne mogu da učitam sporove'),
    );
  });
});
