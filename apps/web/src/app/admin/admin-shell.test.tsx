import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import '../../i18n';
import { localeTag } from '../../lib/format';
import { renderWithProviders } from '../../test/render';
import { AdminShell } from './admin-shell';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const ADMIN_ME = {
  id: '0192f0c0-0000-7000-8000-000000000001',
  email: 'milica@klopino.example',
  name: 'Milica Jović',
  role: 'ADMIN',
  chainId: null,
  chainName: null,
  avatarUrl: null,
  venues: [],
};

/** Badge envelope (`?filter=open&pageSize=1`) — the shell only reads `openCount`. */
function disputesEnvelope(openCount: number) {
  return {
    items:
      openCount > 0
        ? [
            {
              id: '0192f0c0-0000-7000-8000-0000000000d1',
              reservationId: '0192f0c0-0000-7000-8000-0000000000e1',
              code: 'SP-00D1',
              venue: {
                id: '0192f0c0-0000-7000-8000-0000000000a1',
                name: 'Pekara Centar',
                address: 'Njegoševa 42',
              },
              buyerName: 'Ana Anić',
              buyerPhoneMasked: '+3816•••••12',
              reservationDate: '2026-07-24',
              windowStartUtc: '2026-07-24T17:30:00.000Z',
              windowEndUtc: '2026-07-24T18:30:00.000Z',
              decisionDeadlineUtc: '2026-07-26T10:00:00.000Z',
              openedAt: '2026-07-25T10:00:00.000Z',
              status: 'OPEN',
            },
          ]
        : [],
    total: openCount,
    openCount,
    allCount: openCount + 1,
    overdueCount: 0,
    page: 1,
    pageSize: 1,
  };
}

function mockApi({
  me = ADMIN_ME,
  openDisputes = 2,
}: {
  me?: typeof ADMIN_ME | Error;
  openDisputes?: number;
} = {}) {
  apiFetchMock.mockImplementation((path: string) => {
    if (path === '/users/me') {
      return me instanceof Error ? Promise.reject(me) : Promise.resolve(me as never);
    }
    if (path === '/admin/disputes?filter=open&pageSize=1') {
      return Promise.resolve(disputesEnvelope(openDisputes) as never);
    }
    return Promise.reject(new Error(`unexpected ${path}`));
  });
}

function renderShell() {
  return renderWithProviders(
    <Routes>
      <Route path="/admin" element={<AdminShell />}>
        <Route index element={<div data-testid="admin-index" />} />
      </Route>
      <Route path="/venue" element={<div>VENUE_AREA</div>} />
      <Route path="/login" element={<div>LOGIN_AREA</div>} />
    </Routes>,
    { route: '/admin' },
  );
}

describe('AdminShell (sidebar shell)', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  it('renders the 6 nav destinations with Serbian labels in the sidebar', async () => {
    mockApi();
    renderShell();
    const nav = (await screen.findAllByRole('navigation'))[0];
    if (!nav) throw new Error('no navigation rendered');
    const labels = ['Pregled', 'Sporovi', 'Lokali i lanci', 'Kupci', 'Fakture', 'Zaposleni'];
    for (const label of labels) {
      expect(within(nav).getByText(label)).toBeInTheDocument();
    }
    expect(within(nav).getAllByRole('link')).toHaveLength(6);
  });

  it('shows the open-dispute count badge on Sporovi from the envelope openCount', async () => {
    mockApi();
    renderShell();
    // Envelope openCount 2 → the badge reads 2 (sidebar + tablet rail).
    const badges = await screen.findAllByText('2');
    expect(badges.length).toBeGreaterThanOrEqual(1);
  });

  it('renders no badge when there are no OPEN disputes', async () => {
    mockApi({ openDisputes: 0 });
    renderShell();
    await screen.findAllByRole('navigation');
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith('/admin/disputes?filter=open&pageSize=1'),
    );
    expect(screen.queryByText('0')).not.toBeInTheDocument();
    expect(screen.queryByText('1')).not.toBeInTheDocument();
  });

  it('keeps the guard: a non-ADMIN staff user is bounced to /venue', async () => {
    mockApi({ me: { ...ADMIN_ME, role: 'VENUE_OWNER' } });
    renderShell();
    expect(await screen.findByText('VENUE_AREA')).toBeInTheDocument();
  });

  it('keeps the guard: an unauthenticated probe goes to /login', async () => {
    mockApi({ me: new Error('401') });
    renderShell();
    expect(await screen.findByText('LOGIN_AREA')).toBeInTheDocument();
  });

  it('renders the topbar without a search (filters live on each page), with today’s date and the identity card', async () => {
    mockApi();
    renderShell();
    expect(await screen.findByText('Platforma')).toBeInTheDocument();
    expect(screen.queryByRole('search')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/Pretraži/)).not.toBeInTheDocument();
    const expectedDate = new Intl.DateTimeFormat(localeTag('sr'), {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date());
    expect(screen.getByText(expectedDate)).toBeInTheDocument();
    // Signed-in card: initials avatar + name + mono „Platforma" label.
    expect(screen.getAllByText('MJ').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Milica Jović')).toBeInTheDocument();
    expect(screen.getByText('Platforma')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Odjava/ })).toBeInTheDocument();
  });
});
