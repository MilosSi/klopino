import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { formatDate } from '../../lib/format';
import { renderWithProviders } from '../../test/render';
import { AdminBuyersPage } from './buyers-page';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { ApiError, apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const B1 = '0192f0c0-0000-7000-8000-0000000000b1';
const B2 = '0192f0c0-0000-7000-8000-0000000000b2';

const fmt = (iso: string) => formatDate(new Date(iso), 'sr');

const ITEMS = [
  {
    id: B1,
    name: 'Ana Anić',
    email: 'ana.anic@primer.test',
    phoneMasked: '+3816•••••12',
    status: 'ACTIVE',
    effectiveStatus: 'ACTIVE',
    banExpiresAt: null,
    memberSince: '2026-03-12T10:00:00.000Z',
    savedMealsCount: 23,
    activeStrikes: 0,
  },
  {
    id: B2,
    name: 'Bojan Bojanić',
    email: 'bojan.bojanic@primer.test',
    phoneMasked: '+3816•••••47',
    status: 'BANNED',
    effectiveStatus: 'BANNED',
    banExpiresAt: '2026-08-14T10:00:00.000Z',
    memberSince: '2026-05-02T10:00:00.000Z',
    savedMealsCount: 4,
    activeStrikes: 3,
  },
];

type Overrides = {
  list?: Record<string, unknown>;
  listError?: ApiError;
};

function mockApi(overrides: Overrides = {}) {
  const list = {
    items: ITEMS,
    total: 30,
    statusCounts: { ACTIVE: 28, BANNED: 2 },
    page: 1,
    pageSize: 12,
    ...overrides.list,
  };
  apiFetchMock.mockImplementation(((path: string) => {
    if (overrides.listError) return Promise.reject(overrides.listError);
    const url = new URL(`http://test.local${path}`);
    if (url.pathname === '/admin/buyers') return Promise.resolve(list as never);
    return Promise.reject(new Error(`unexpected ${path}`));
  }) as never);
}

function LocationSpy() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderPage(route = '/admin/buyers') {
  return renderWithProviders(
    <Routes>
      <Route
        path="/admin/buyers"
        element={
          <>
            <AdminBuyersPage />
            <LocationSpy />
          </>
        }
      />
      <Route path="/admin/buyers/:id" element={<LocationSpy />} />
    </Routes>,
    { route },
  );
}

describe('AdminBuyersPage — browsable table', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi();
  });

  it('browses the whole base by default: heading, plural subtitle, one list fetch with the default params', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Kupci' })).toBeInTheDocument();
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        '/admin/buyers?sort=memberSince&desc=true&page=1&pageSize=12',
      ),
    );
    // Subtitle: statusCounts sum with the sr plural (30 → „kupaca").
    expect(await screen.findByText('30 kupaca u bazi')).toBeInTheDocument();
  });

  it('renders the table rows: name + email sub, masked phone, i18n status pill, member date, meals, strikes („—" at 0)', async () => {
    renderPage();
    expect(await screen.findByText('Ana Anić')).toBeInTheDocument();
    expect(screen.getByText('ana.anic@primer.test')).toBeInTheDocument();
    expect(screen.getByText('+3816•••••12')).toBeInTheDocument();
    expect(screen.getByText(fmt('2026-03-12T10:00:00.000Z'))).toBeInTheDocument();
    expect(screen.getByText('23')).toBeInTheDocument();
    // effectiveStatus through i18n — never the raw enum.
    expect(screen.getByText('Pauziran')).toBeInTheDocument();
    expect(screen.queryByText('BANNED')).not.toBeInTheDocument();
    // Strikes: plain count when > 0, muted „—" at 0 (scoped to the rows so
    // the numbered pagination buttons never collide with the count).
    const bojanRow = screen.getByText('Bojan Bojanić').closest('tr');
    const anaRow = screen.getByText('Ana Anić').closest('tr');
    if (!bojanRow || !anaRow) throw new Error('missing table rows');
    expect(within(bojanRow).getByText('3')).toBeInTheDocument();
    expect(within(anaRow).getByText('—')).toBeInTheDocument();
  });

  it('status pills carry the statusCounts and filter server-side with a page reset', async () => {
    renderPage('/admin/buyers?page=2');
    await screen.findByText('Ana Anić');
    expect(screen.getByRole('button', { name: /Svi/ })).toHaveTextContent('30');
    expect(screen.getByRole('button', { name: /Aktivni/ })).toHaveTextContent('28');
    expect(screen.getByRole('button', { name: /Pauzirani/ })).toHaveTextContent('2');

    await userEvent.click(screen.getByRole('button', { name: /Pauzirani/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('status=BANNED')),
    );
    const call = apiFetchMock.mock.calls.findLast(([path]) =>
      String(path).includes('status=BANNED'),
    );
    expect(String(call?.[0])).toContain('page=1');
  });

  it('debounces the search into the q param (min 3 chars) and resets the page', async () => {
    renderPage('/admin/buyers?page=3');
    await screen.findByText('Ana Anić');
    const input = screen.getByPlaceholderText('Pretraži ime, e-poštu ili telefon');
    await userEvent.type(input, 'ana');
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('q=ana')),
    );
    const call = apiFetchMock.mock.calls.findLast(([path]) => String(path).includes('q=ana'));
    expect(String(call?.[0])).toContain('page=1');
  });

  it('a 1–2 char query never leaves the client (empty q stays a valid browse)', async () => {
    renderPage();
    await screen.findByText('Ana Anić');
    const input = screen.getByPlaceholderText('Pretraži ime, e-poštu ili telefon');
    await userEvent.type(input, 'an');
    // Give the 300ms debounce a chance to (wrongly) fire.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(apiFetchMock).not.toHaveBeenCalledWith(expect.stringContaining('q=an'));
  });

  it('sorts server-side: Spaseno obroka → savedMeals asc first, then desc on repeat', async () => {
    renderPage();
    await screen.findByText('Ana Anić');
    await userEvent.click(screen.getByRole('button', { name: /Spaseno obroka/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        expect.stringContaining('sort=savedMeals&desc=false'),
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: /Spaseno obroka/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        expect.stringContaining('sort=savedMeals&desc=true'),
      ),
    );
  });

  it('sorts by name and by member date through the column headers', async () => {
    renderPage();
    await screen.findByText('Ana Anić');
    await userEvent.click(screen.getByRole('button', { name: /Kupac/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('sort=name&desc=false')),
    );
    await userEvent.click(screen.getByRole('button', { name: /Član od/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        expect.stringContaining('sort=memberSince&desc=false'),
      ),
    );
  });

  it('a row click opens the profile route carrying the list params for the back-link', async () => {
    renderPage('/admin/buyers?status=BANNED&page=2');
    await userEvent.click(await screen.findByText('Ana Anić'));
    await waitFor(() =>
      expect(screen.getByTestId('location').textContent).toBe(
        `/admin/buyers/${B1}?status=BANNED&page=2`,
      ),
    );
  });

  it('server pagination: numbered footer with the range label; next page updates the URL', async () => {
    renderPage();
    expect(await screen.findByText('1–12 od 30')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sledeća strana' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('page=2')),
    );
  });

  it('zero rows render the browse empty state', async () => {
    mockApi({ list: { items: [], total: 0, statusCounts: { ACTIVE: 0, BANNED: 0 } } });
    renderPage();
    expect(await screen.findByText('Nema kupaca za zadate filtere.')).toBeInTheDocument();
  });

  it('a failed list load renders the alert', async () => {
    mockApi({ listError: new ApiError('UNKNOWN', 500) });
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ne mogu da učitam kupce. Pokušaj ponovo.',
    );
  });
});
