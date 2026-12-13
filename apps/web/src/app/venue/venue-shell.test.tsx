import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { renderWithProviders } from '../../test/render';
import { AppRoutes } from '../router';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const VENUE = {
  id: '0192f0c0-0000-7000-8000-000000000001',
  chainId: '0192f0c0-0000-7000-8000-000000000002',
  name: 'Pekara Test',
  type: 'BAKERY',
  address: 'Adresa 1',
  fiscalArticleName: 'Kesa',
  lat: 44.8,
  lng: 20.4,
  collectedBagsTotal: 0,
  usesChainDefault: true,
  status: 'ACTIVE',
};

const OVERVIEW = {
  bagsSold: 4,
  bagsPublished: 20,
  revenue: 1700,
  pickupRate: 0.8,
  noShowRate: 0.2,
  sellThroughRate: 0.25,
  co2eSavedKg: 10.8,
  deltas: {
    bagsSold: 0.5,
    revenue: null,
    pickupRate: 0.03,
    noShowRate: -0.01,
    sellThroughRate: null,
  },
  previous: {
    bagsSold: 2,
    revenue: 1500,
    pickupRate: 0.77,
    noShowRate: 0.21,
    sellThroughRate: null,
  },
  weekdayAverages: [3, 2, 2.5, 4, 5, 6.25, 0],
  window: {
    start: '2026-07-01',
    end: '2026-07-04',
    prevStart: '2026-06-27',
    prevEnd: '2026-06-30',
  },
  platformFeeMonth: { total: 1360, bagFees: 960, monthlyFees: 400 },
  attention: [{ kind: 'NO_OFFER_TODAY', venueId: null, venueName: null, value: 1 }],
  trend: Array.from({ length: 30 }, (_, i) => ({
    date: `2026-06-${String(i + 1).padStart(2, '0')}`,
    bagsSold: i % 5,
    revenue: (i % 5) * 400,
  })),
  venuesToday: [
    {
      venueId: VENUE.id,
      name: 'Pekara Test',
      published: 6,
      remaining: 1,
      reserved: 2,
      collected: 3,
      noShow: 1,
    },
  ],
};

function mockSession(role: 'VENUE_STAFF' | 'CHAIN_OWNER' | 'VENUE_OWNER') {
  apiFetchMock.mockImplementation((path: string): Promise<unknown> => {
    if (path === '/venues') return Promise.resolve([VENUE]);
    if (path === '/users/me') {
      return Promise.resolve({
        id: '0192f0c0-0000-7000-8000-000000000003',
        email: 'x@x.test',
        name: 'Mika',
        role,
        chainId: VENUE.chainId,
        chainName: 'Pekara Primer',
      });
    }
    if (path.startsWith('/overview')) return Promise.resolve(OVERVIEW);
    if (path.includes('/daily-offers')) return Promise.resolve([]);
    if (path.includes('/reservations')) return Promise.resolve([]);
    return Promise.resolve(undefined);
  });
}

beforeEach(() => {
  apiFetchMock.mockReset();
  // Nothing else clears the persisted venue pick between tests.
  localStorage.clear();
});

describe('VenueShell navigation (RBAC-aware)', () => {
  it('a worker sees no nav and lands on the day screen', async () => {
    mockSession('VENUE_STAFF');
    renderWithProviders(<AppRoutes />, { route: '/venue' });

    expect(await screen.findByText('Danas nema ponude.')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('a worker gets a header „Moj profil" link (their only profile entry)', async () => {
    mockSession('VENUE_STAFF');
    renderWithProviders(<AppRoutes />, { route: '/venue' });

    await screen.findByText('Danas nema ponude.');
    const profile = await screen.findByRole('link', { name: 'Moj profil' });
    expect(profile).toHaveAttribute('href', '/venue/profile');
  });

  it('an owner also gets the header „Moj profil" link (all-roles entry)', async () => {
    mockSession('CHAIN_OWNER');
    renderWithProviders(<AppRoutes />, { route: '/venue' });

    await screen.findByText('Pregled poslovanja');
    // OWNER gets the header chip AND the sidebar footer card — both point at
    // the profile; the point is the header entry exists for non-staff too.
    const profiles = await screen.findAllByRole('link', { name: 'Moj profil' });
    expect(profiles.length).toBeGreaterThan(0);
    for (const profile of profiles) {
      expect(profile).toHaveAttribute('href', '/venue/profile');
    }
  });

  it('the header profile chip renders the avatar photo when me.avatarUrl is set', async () => {
    apiFetchMock.mockImplementation((path: string): Promise<unknown> => {
      if (path === '/venues') return Promise.resolve([VENUE]);
      if (path === '/users/me') {
        return Promise.resolve({
          id: '0192f0c0-0000-7000-8000-000000000003',
          email: 'x@x.test',
          name: 'Mika',
          role: 'VENUE_STAFF',
          chainId: VENUE.chainId,
          chainName: 'Pekara Primer',
          avatarUrl: 'https://x/y.jpg',
        });
      }
      if (path.startsWith('/overview')) return Promise.resolve(OVERVIEW);
      if (path.includes('/daily-offers')) return Promise.resolve([]);
      if (path.includes('/reservations')) return Promise.resolve([]);
      return Promise.resolve(undefined);
    });
    renderWithProviders(<AppRoutes />, { route: '/venue' });

    await screen.findByText('Danas nema ponude.');
    const profile = await screen.findByRole('link', { name: 'Moj profil' });
    const img = profile.querySelector('img');
    expect(img).toHaveAttribute('src', 'https://x/y.jpg');
  });

  it('an owner lands on Pregled and gets the six manager sections', async () => {
    mockSession('CHAIN_OWNER');
    renderWithProviders(<AppRoutes />, { route: '/venue' });

    expect(await screen.findByText('Pregled poslovanja')).toBeInTheDocument();
    const navs = await screen.findAllByRole('navigation');
    const text = navs.map((nav) => nav.textContent).join(' ');
    for (const label of ['Pregled', 'Danas', 'Lokali', 'Ponuda', 'Izveštaji', 'Zaposleni']) {
      expect(text).toContain(label);
    }
  });

  it('an owner can open the Ponuda section', async () => {
    const user = userEvent.setup();
    mockSession('CHAIN_OWNER');
    renderWithProviders(<AppRoutes />, { route: '/venue' });

    await screen.findByText('Pregled poslovanja');
    const links = screen.getAllByRole('link', { name: /Ponuda/ });
    const first = links[0];
    if (!first) throw new Error('nav link missing');
    await user.click(first);
    expect(await screen.findByRole('heading', { name: 'Ponuda' })).toBeInTheDocument();
    expect(screen.getByText('Podrazumevana ponuda lanca')).toBeInTheDocument();
  });

  it('chain settings: CHAIN_OWNER gets the entry, VENUE_OWNER is bounced off the route', async () => {
    mockSession('CHAIN_OWNER');
    const { unmount } = renderWithProviders(<AppRoutes />, { route: '/venue' });
    await screen.findByText('Pregled poslovanja');
    expect(screen.getAllByRole('link', { name: 'Podešavanja lanca' }).length).toBeGreaterThan(0);
    unmount();

    mockSession('VENUE_OWNER');
    renderWithProviders(<AppRoutes />, { route: '/venue/settings' });
    expect(await screen.findByText('Pregled poslovanja')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Podešavanja lanca' })).not.toBeInTheDocument();
  });

  it('a worker deep-linking to an owner section is bounced to the day screen', async () => {
    mockSession('VENUE_STAFF');
    renderWithProviders(<AppRoutes />, { route: '/venue/offer' });

    await waitFor(() => {
      expect(screen.queryByText('Ova sekcija stiže uskoro.')).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Danas nema ponude.')).toBeInTheDocument();
  });

  it('renders Izveštaji as a group with Finansijski izveštaj and Napomene sub-links', async () => {
    const user = userEvent.setup();
    mockSession('CHAIN_OWNER');
    renderWithProviders(<AppRoutes />, { route: '/venue' });

    await screen.findByText('Pregled poslovanja');
    const group = await screen.findByRole('button', { name: 'Izveštaji' });
    await user.click(group);

    expect(screen.getByRole('link', { name: 'Finansijski izveštaj' })).toHaveAttribute(
      'href',
      '/venue/reports/finance',
    );
    expect(screen.getByRole('link', { name: 'Napomene' })).toHaveAttribute(
      'href',
      '/venue/reports/notes',
    );
  });

  it('auto-expands Izveštaji when landing directly inside the section', async () => {
    mockSession('CHAIN_OWNER');
    renderWithProviders(<AppRoutes />, { route: '/venue/reports/notes' });

    expect(await screen.findByRole('link', { name: 'Finansijski izveštaj' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Napomene' })).toBeInTheDocument();
  });

  it('a fresh chain with 0 venues sees the empty state, then the day screen appears once a venue is added — no reload', async () => {
    let venuesCallCount = 0;
    apiFetchMock.mockImplementation((path: string): Promise<unknown> => {
      if (path === '/venues') {
        venuesCallCount += 1;
        return Promise.resolve(venuesCallCount === 1 ? [] : [VENUE]);
      }
      if (path === '/users/me') {
        return Promise.resolve({
          id: '0192f0c0-0000-7000-8000-000000000003',
          email: 'x@x.test',
          name: 'Mika',
          role: 'CHAIN_OWNER',
          chainId: VENUE.chainId,
          chainName: 'Pekara Primer',
        });
      }
      if (path.includes('/daily-offers')) return Promise.resolve([]);
      if (path.includes('/reservations')) return Promise.resolve([]);
      return Promise.resolve(undefined);
    });

    const { queryClient } = renderWithProviders(<AppRoutes />, { route: '/venue/day' });

    expect(await screen.findByText('Još nemate lokala')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Dodaj lokal' })).toHaveAttribute(
      'href',
      '/venue/locations',
    );

    // A venue gets added elsewhere in the app (e.g. the add-venue dialog),
    // which invalidates the `['venues']` query — simulate that refetch.
    await queryClient.invalidateQueries({ queryKey: ['venues'] });

    expect(await screen.findByText('Danas nema ponude.')).toBeInTheDocument();
    expect(screen.queryByText('Još nemate lokala')).not.toBeInTheDocument();
  });

  it('a VENUE_STAFF with 0 assigned venues sees assignment copy, not the owner CTA', async () => {
    apiFetchMock.mockImplementation((path: string): Promise<unknown> => {
      if (path === '/venues') return Promise.resolve([]);
      if (path === '/users/me') {
        return Promise.resolve({
          id: '0192f0c0-0000-7000-8000-000000000003',
          email: 'x@x.test',
          name: 'Mika',
          role: 'VENUE_STAFF',
          chainId: VENUE.chainId,
          chainName: 'Pekara Primer',
        });
      }
      return Promise.resolve(undefined);
    });

    renderWithProviders(<AppRoutes />, { route: '/venue/day' });

    const heading = await screen.findByRole('heading', { name: 'Nemate dodeljen lokal' });
    expect(screen.getByText('Obratite se vlasniku da vas doda u svoj lokal.')).toBeInTheDocument();
    // Scoped to the empty-state block — the header's own „Moj profil" link
    // must not make this assertion pass by accident.
    const emptyState = heading.parentElement as HTMLElement;
    expect(within(emptyState).queryByRole('link')).not.toBeInTheDocument();
  });

  it('lets the owner manually collapse Izveštaji while inside the section', async () => {
    const user = userEvent.setup();
    mockSession('CHAIN_OWNER');
    renderWithProviders(<AppRoutes />, { route: '/venue/reports/notes' });

    const group = await screen.findByRole('button', { name: 'Izveštaji' });
    expect(group).toHaveAttribute('aria-expanded', 'true');
    await user.click(group);

    expect(group).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Finansijski izveštaj' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Napomene' })).not.toBeInTheDocument();
  });
});

describe('Pregled (overview page)', () => {
  it('shows chain header, KPIs and the venues-today table from the API', async () => {
    mockSession('CHAIN_OWNER');
    renderWithProviders(<AppRoutes />, { route: '/venue' });

    expect(await screen.findByText('Pregled poslovanja')).toBeInTheDocument();
    expect(screen.getByText(/Pekara Primer/)).toBeInTheDocument();
    expect(screen.getByText('Lokali: 1')).toBeInTheDocument();
    expect(await screen.findByText(/u poređenju sa/)).toBeInTheDocument();

    // Hero + satellite KPIs ("4" also appears as chart labels — assert non-empty)
    expect(await screen.findByText(/Zadržan prihod/)).toBeInTheDocument();
    expect(screen.getByText('1.700')).toBeInTheDocument(); // hero value (RSD is a separate suffix)
    expect(screen.getByText('Prodato kesa')).toBeInTheDocument();
    expect((await screen.findAllByText('4')).length).toBeGreaterThan(0);
    expect(screen.getByText('80%')).toBeInTheDocument(); // pickup rate
    expect(screen.getByText('20%')).toBeInTheDocument(); // no-show rate
    // Every percent names its comparison window (4 previous days here).
    expect(screen.getAllByText(/vs prethodnih 4 dana/).length).toBeGreaterThan(0);

    // Attention list renders typed signals from real data.
    expect(screen.getByText(/Traži pažnju/)).toBeInTheDocument();
    expect(screen.getByText('Lokali bez današnje ponude: 1')).toBeInTheDocument();

    // Mission + sell-through + platform-fee panels
    expect(screen.getByText('Spaseni obroci')).toBeInTheDocument();
    expect(screen.getByText(/kg CO₂/)).toBeInTheDocument();
    expect(screen.getByText('25%')).toBeInTheDocument(); // sell-through progress label
    expect(screen.getByText(/od 20 objavljenih/)).toBeInTheDocument();
    expect(screen.getByText('Naknada platforme · ovaj mesec')).toBeInTheDocument();
    expect(screen.getByText('1.360')).toBeInTheDocument(); // fee value (RSD suffix separate)
    expect(screen.getByText('Prosečna prodaja po danu')).toBeInTheDocument();

    // Venues-today table — the shared DataTable; the venue name stays clickable.
    expect(screen.getByText('Lokali danas')).toBeInTheDocument();
    const row = screen.getByRole('button', { name: /Pekara Test/ }).closest('tr') as HTMLElement;
    expect(row).toHaveTextContent('6');
    expect(row).toHaveTextContent('2');
    expect(row).toHaveTextContent('3');
    expect(row).toHaveTextContent('1');
  });

  it('pause quick action closes the selected venue day (PATCH total 0)', async () => {
    const user = userEvent.setup();
    mockSession('CHAIN_OWNER');
    const OFFER_ID = '0192f0c0-0000-7000-8000-0000000000aa';
    apiFetchMock.mockImplementation((path: string): Promise<unknown> => {
      if (path === '/venues') return Promise.resolve([VENUE]);
      if (path === '/users/me') {
        return Promise.resolve({
          id: '0192f0c0-0000-7000-8000-000000000003',
          email: 'x@x.test',
          name: 'Mika',
          role: 'CHAIN_OWNER',
          chainId: VENUE.chainId,
          chainName: 'Pekara Primer',
        });
      }
      if (path.startsWith('/overview')) return Promise.resolve(OVERVIEW);
      if (path.includes('/daily-offers') && !path.startsWith('/daily-offers')) {
        return Promise.resolve([
          {
            id: OFFER_ID,
            venueId: VENUE.id,
            date: '2026-07-04',
            bagCountTotal: 6,
            bagCountRemaining: 2,
            price: 400,
            windowStartUtc: new Date().toISOString(),
            windowEndUtc: new Date().toISOString(),
            status: 'PUBLISHED',
          },
        ]);
      }
      return Promise.resolve(undefined);
    });

    renderWithProviders(<AppRoutes />, { route: '/venue' });
    await user.click(await screen.findByRole('button', { name: 'Pauziraj danas' }));

    // Dialog: confirm pausing the (only) venue.
    const confirm = await screen.findByRole('button', { name: 'Pauziraj' });
    await user.click(confirm);

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/daily-offers/${OFFER_ID}`,
        expect.objectContaining({ method: 'PATCH', body: { bagCountTotal: 0 } }),
      );
    });
  });
});
