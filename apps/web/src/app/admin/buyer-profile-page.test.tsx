import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { formatDate } from '../../lib/format';
import { renderWithProviders } from '../../test/render';
import { AdminBuyerProfilePage } from './buyer-profile-page';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { ApiError, apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const B1 = '0192f0c0-0000-7000-8000-0000000000b1';
const S1 = '0192f0c0-0000-7000-8000-00000000005a';
const S2 = '0192f0c0-0000-7000-8000-00000000005b';
const R1 = '0192f0c0-0000-7000-8000-00000000007a';
const R2 = '0192f0c0-0000-7000-8000-00000000007b';
const T1 = '0192f0c0-0000-7000-8000-00000000009a';
const V1 = '0192f0c0-0000-7000-8000-0000000000a1';

const fmt = (iso: string) => formatDate(new Date(iso), 'sr');

const DETAIL = {
  id: B1,
  phoneMasked: '+3816•••••12',
  status: 'ACTIVE',
  banExpiresAt: null,
  activeStrikes: 2,
  recentOutcomes: [
    {
      reservationId: R2,
      status: 'NO_SHOW',
      date: '2026-07-18',
      venueName: 'Pekara Sunce',
      code: '77110',
    },
    {
      reservationId: R1,
      status: 'COLLECTED',
      date: '2026-07-12',
      venueName: 'Marketi Duga',
      code: '66100',
    },
  ],
  name: 'Ana Anić',
  email: 'ana.anic@primer.test',
  emailVerified: true,
  memberSince: '2026-03-12T10:00:00.000Z',
  savedMealsCount: 23,
  effectiveStatus: 'ACTIVE',
  banContext: null,
  strikes: [
    {
      id: S1,
      reason: 'NO_SHOW',
      at: '2026-07-18T10:00:00.000Z',
      expiresAt: '2026-08-17T10:00:00.000Z',
    },
    {
      id: S2,
      reason: 'LOST_DISPUTE',
      at: '2026-07-02T10:00:00.000Z',
      expiresAt: '2026-08-01T10:00:00.000Z',
    },
  ],
  banThreshold: 3,
  activeReservations: [
    {
      id: R1,
      code: '88512',
      status: 'RESERVED',
      venueName: 'Pekara Sunce',
      venueAddress: 'Njegoševa 8',
      date: '2026-07-27',
      windowStartUtc: '2026-07-27T17:30:00.000Z',
      windowEndUtc: '2026-07-27T18:30:00.000Z',
      price: 400,
    },
  ],
  lastRatings: [
    { stars: 5, venueName: 'Marketi Duga', date: '2026-07-20T10:00:00.000Z', countsNow: true },
    { stars: 4, venueName: 'Mlekara Proba', date: '2026-07-12T10:00:00.000Z', countsNow: false },
  ],
  priorityTokens: [],
  stats: { totalReservations: 31, collected: 24, noShows: 2, cancels: 4 },
  topVenues: [
    { venueName: 'Marketi Duga', collectedCount: 11, lastCollectedAt: '2026-07-12' },
    { venueName: 'Pekara Sunce', collectedCount: 1, lastCollectedAt: '2026-06-30' },
  ],
};

type Overrides = {
  detail?: Record<string, unknown>;
  mutationError?: ApiError;
};

function mockApi(overrides: Overrides = {}) {
  const detail = { ...DETAIL, ...overrides.detail };
  apiFetchMock.mockImplementation(((path: string, options?: { method?: string }) => {
    if (options?.method !== undefined && options.method !== 'GET') {
      if (overrides.mutationError) return Promise.reject(overrides.mutationError);
      return Promise.resolve(detail as never);
    }
    if (path.startsWith('/admin/buyers/')) return Promise.resolve(detail as never);
    return Promise.reject(new Error(`unexpected ${path}`));
  }) as never);
}

function LocationSpy() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderPage(route = `/admin/buyers/${B1}`) {
  return renderWithProviders(
    <Routes>
      <Route
        path="/admin/buyers/:id"
        element={
          <>
            <AdminBuyerProfilePage />
            <LocationSpy />
          </>
        }
      />
      <Route path="/admin/buyers" element={<LocationSpy />} />
    </Routes>,
    { route },
  );
}

describe('AdminBuyerProfilePage — identity card', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi();
  });

  it('fetches the detail by the route id and renders header + fields', async () => {
    renderPage();
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledWith(`/admin/buyers/${B1}`));
    expect(await screen.findByText('Ana Anić')).toBeInTheDocument();
    expect(screen.getByText('ana.anic@primer.test')).toBeInTheDocument();
    expect(screen.getByText('verifikovana')).toBeInTheDocument();
    expect(screen.getByText('+3816•••••12')).toBeInTheDocument();
    expect(screen.getByText('Član od')).toBeInTheDocument();
    expect(screen.getByText(fmt('2026-03-12T10:00:00.000Z'))).toBeInTheDocument();
    expect(screen.getByText('Spaseno obroka')).toBeInTheDocument();
    expect(screen.getByText('23')).toBeInTheDocument();
    expect(screen.getByText('Status naloga')).toBeInTheDocument();
    expect(screen.getByText('Aktivan')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Pauziraj nalog/ })).toBeInTheDocument();
  });

  it('breadcrumb „Svi kupci" links back to the list preserving the carried params', async () => {
    renderPage(`/admin/buyers/${B1}?status=BANNED&page=2`);
    await screen.findByText('Ana Anić');
    const back = screen.getByRole('link', { name: 'Svi kupci' });
    await userEvent.click(back);
    expect(screen.getByTestId('location').textContent).toBe('/admin/buyers?status=BANNED&page=2');
  });

  it('hides the verifikovana chip when the email is not verified', async () => {
    mockApi({ detail: { emailVerified: false } });
    renderPage();
    await screen.findByText('Ana Anić');
    expect(screen.queryByText('verifikovana')).not.toBeInTheDocument();
  });

  it('uses effectiveStatus: an expired timed ban renders Aktivan with the pause button', async () => {
    mockApi({
      detail: {
        status: 'BANNED',
        banExpiresAt: '2026-07-01T00:00:00.000Z',
        effectiveStatus: 'ACTIVE',
        banContext: null,
      },
    });
    renderPage();
    await screen.findByText('Ana Anić');
    expect(screen.getByText('Aktivan')).toBeInTheDocument();
    expect(screen.queryByText('Pauziran')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Pauziraj nalog/ })).toBeInTheDocument();
  });

  it('renders the strikes table via i18n reasons and the dynamic threshold sub', async () => {
    renderPage();
    expect(await screen.findByText('Strajkovi')).toBeInTheDocument();
    expect(screen.getByText('2 aktivna · 3. pauzira nalog')).toBeInTheDocument();
    expect(screen.getByText('Nedolazak')).toBeInTheDocument();
    expect(screen.getByText('Izgubljen spor')).toBeInTheDocument();
    expect(screen.queryByText('LOST_DISPUTE')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Ukloni strajk' }).length).toBe(2);
  });

  it('renders active reservations with RZ- code, venue, date · window · price and the read-only note', async () => {
    renderPage();
    expect(await screen.findByText('Aktivne rezervacije')).toBeInTheDocument();
    expect(screen.getByText('RZ-88512')).toBeInTheDocument();
    expect(screen.getByText('Aktivna')).toBeInTheDocument();
    expect(screen.getByText('Pekara Sunce — Njegoševa 8')).toBeInTheDocument();
    const sub = screen.getByText(new RegExp(`400\\s*RSD`));
    expect(sub.textContent).toContain(fmt('2026-07-27T00:00:00'));
    expect(
      screen.getByText('Samo za čitanje — rezervacije se ne menjaju iz admina.'),
    ).toBeInTheDocument();
  });

  it('renders last ratings with the „ne računa se" chip only when countsNow is false', async () => {
    renderPage();
    expect(await screen.findByText('Poslednje ocene')).toBeInTheDocument();
    expect(screen.getByText('★ 5')).toBeInTheDocument();
    expect(screen.getByText('★ 4')).toBeInTheDocument();
    expect(screen.getAllByText('ne računa se').length).toBe(1);
  });

  it('renders one line per live priority token, with the aimed venue when targeted', async () => {
    mockApi({
      detail: {
        priorityTokens: [
          { id: T1, source: 'DISPUTE_WON', expiresAt: '2026-08-10T10:00:00.000Z', target: null },
          {
            id: '0192f0c0-0000-7000-8000-00000000009b',
            source: 'LATE_VENUE_CANCEL',
            expiresAt: '2026-08-12T10:00:00.000Z',
            target: { venueId: V1, venueName: 'Pekara Sunce' },
          },
        ],
      },
    });
    renderPage();
    await screen.findByText('Ana Anić');
    expect(
      screen.getByText(`Prioritetni token · važi do ${fmt('2026-08-10T10:00:00.000Z')}`),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        `Prioritetni token · važi do ${fmt('2026-08-12T10:00:00.000Z')} · uperen u Pekara Sunce`,
      ),
    ).toBeInTheDocument();
  });

  it('a failed detail load renders the alert', async () => {
    apiFetchMock.mockReset();
    apiFetchMock.mockRejectedValue(new ApiError('UNKNOWN', 500));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ne mogu da učitam kupca. Osveži stranicu.',
    );
  });
});

describe('AdminBuyerProfilePage — habits', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi();
  });

  it('renders the stats grid with the four mono-labeled numbers', async () => {
    renderPage();
    expect(await screen.findByText('Navike')).toBeInTheDocument();
    expect(screen.getByText('Ukupno rezervacija')).toBeInTheDocument();
    expect(screen.getByText('31')).toBeInTheDocument();
    // „Preuzeto" also labels a status pill below — the stats label adds one more.
    expect(screen.getAllByText('Preuzeto').length).toBeGreaterThan(0);
    expect(screen.getByText('24')).toBeInTheDocument();
    expect(screen.getByText('Nedolasci')).toBeInTheDocument();
    // „Otkazano" not „Otkazi": the diacritics gate denylists the token
    // (verb-imperative ambiguity), and the passive matches „Preuzeto".
    expect(screen.getByText('Otkazano')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('renders Omiljeni lokali with the plural count · last-date line', async () => {
    renderPage();
    expect(await screen.findByText('Omiljeni lokali')).toBeInTheDocument();
    expect(
      screen.getByText(`11 preuzimanja · poslednje ${fmt('2026-07-12T00:00:00')}`),
    ).toBeInTheDocument();
    expect(
      screen.getByText(`1 preuzimanje · poslednje ${fmt('2026-06-30T00:00:00')}`),
    ).toBeInTheDocument();
  });

  it('renders the recent outcomes with venue, RZ- code and the i18n status pill', async () => {
    renderPage();
    expect(await screen.findByText('Poslednje rezervacije')).toBeInTheDocument();
    expect(screen.getByText('RZ-77110')).toBeInTheDocument();
    expect(screen.getByText('RZ-66100')).toBeInTheDocument();
    // Status through i18n — never the raw enum. „Preuzeto" also labels the
    // stats grid, so at least two occurrences exist with the pill.
    expect(screen.getByText('Nije preuzeto')).toBeInTheDocument();
    expect(screen.getAllByText('Preuzeto').length).toBeGreaterThan(1);
    expect(screen.queryByText('NO_SHOW')).not.toBeInTheDocument();
  });

  it('empty habits render the empty texts', async () => {
    mockApi({
      detail: {
        stats: { totalReservations: 0, collected: 0, noShows: 0, cancels: 0 },
        topVenues: [],
        recentOutcomes: [],
      },
    });
    renderPage();
    await screen.findByText('Navike');
    expect(screen.getByText('Još nema preuzimanja.')).toBeInTheDocument();
    expect(screen.getByText('Još nema rezervacija.')).toBeInTheDocument();
  });
});

describe('AdminBuyerProfilePage — paused state', () => {
  const BANNED_DETAIL = {
    status: 'BANNED',
    effectiveStatus: 'BANNED',
    banExpiresAt: '2026-08-14T10:00:00.000Z',
    banContext: {
      reason: 'tri strajka u 30 dana',
      byName: 'Milica Jović',
      at: '2026-07-15T10:00:00.000Z',
    },
  };

  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  it('timed ban: banner with expiry, reason, admin name and date; pill Pauziran; no pause button', async () => {
    mockApi({ detail: BANNED_DETAIL });
    renderPage();
    expect(
      await screen.findByText(`Nalog je pauziran do ${fmt('2026-08-14T10:00:00.000Z')}`),
    ).toBeInTheDocument();
    const sub = screen.getByText(/Razlog: tri strajka u 30 dana\./);
    expect(sub.textContent).toContain('Milica Jović');
    expect(sub.textContent).toContain(fmt('2026-07-15T10:00:00.000Z'));
    expect(screen.getByText('Pauziran')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pauziraj nalog/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Skini pauzu' })).toBeInTheDocument();
  });

  it('permanent ban renders the trajno title', async () => {
    mockApi({ detail: { ...BANNED_DETAIL, banExpiresAt: null } });
    renderPage();
    expect(await screen.findByText('Nalog je trajno pauziran')).toBeInTheDocument();
  });

  it('auto-ban (byName null) renders „Automatski (strajkovi)"', async () => {
    mockApi({
      detail: { ...BANNED_DETAIL, banContext: { ...BANNED_DETAIL.banContext, byName: null } },
    });
    renderPage();
    const sub = await screen.findByText(/Razlog: tri strajka u 30 dana\./);
    expect(sub.textContent).toContain('Automatski (strajkovi)');
  });

  it('Skini pauzu fires DELETE /admin/buyers/:id/ban and refetches', async () => {
    mockApi({ detail: BANNED_DETAIL });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Skini pauzu' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/buyers/${B1}/ban`, { method: 'DELETE' }),
    );
  });
});

describe('AdminBuyerProfilePage — remove-strike modal', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi();
  });

  async function openRemoveModal() {
    renderPage();
    await screen.findByText('Ana Anić');
    const [first] = screen.getAllByRole('button', { name: 'Ukloni strajk' });
    if (!first) throw new Error('no remove-strike button');
    await userEvent.click(first);
    return screen.findByRole('dialog');
  }

  it('renders the sub, the n−1 plural consequence, the no-auto-unban row and the audit row', async () => {
    const dialog = await openRemoveModal();
    expect(within(dialog).getByText('Ukloni strajk?')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        `Ana Anić · strajk „Nedolazak" od ${fmt('2026-07-18T10:00:00.000Z')}`,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('1 strajkom', { selector: 'b' })).toBeInTheDocument();
    expect(within(dialog).getByText(/umesto 2\./)).toBeInTheDocument();
    expect(
      within(dialog).getByText('Pauza naloga se ne skida automatski — skini je posebno ako treba.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Radnja se beleži uz tvoje ime.')).toBeInTheDocument();
  });

  it('confirming fires DELETE on the strike and closes', async () => {
    const dialog = await openRemoveModal();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ukloni strajk' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/buyers/${B1}/strikes/${S1}`, {
        method: 'DELETE',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('a 404 on repeat is treated as already-removed: modal closes, no error', async () => {
    mockApi({ mutationError: new ApiError('NOT_FOUND', 404) });
    const dialog = await openRemoveModal();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ukloni strajk' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('AdminBuyerProfilePage — pause-account modal', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi();
  });

  async function openPauseModal() {
    renderPage();
    await screen.findByText('Ana Anić');
    await userEvent.click(screen.getByRole('button', { name: /Pauziraj nalog/ }));
    return screen.findByRole('dialog');
  }

  it('renders the danger copy: sub, consequence rows with the RZ codes, mandatory reason', async () => {
    const dialog = await openPauseModal();
    expect(within(dialog).getByText('Pauziraj nalog kupca?')).toBeInTheDocument();
    expect(within(dialog).getByText('Ana Anić · ana.anic@primer.test')).toBeInTheDocument();
    expect(within(dialog).getByText(/ne može da rezerviše/)).toBeInTheDocument();
    expect(within(dialog).getByText(/RZ-88512/)).toBeInTheDocument();
    expect(within(dialog).getByText(/kese se vraćaju u ponudu/)).toBeInTheDocument();
    expect(
      within(dialog).getByText('Kupac dobija e-poštu sa razlogom i datumom isteka.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Razlog pauze')).toBeInTheDocument();
    expect(within(dialog).getByText('obavezno')).toBeInTheDocument();
  });

  it('reason gate: confirm disabled until ≥ 5 chars', async () => {
    const dialog = await openPauseModal();
    const confirm = within(dialog).getByRole('button', { name: 'Pauziraj nalog' });
    expect(confirm).toBeDisabled();
    const reason = within(dialog).getByRole('textbox');
    await userEvent.type(reason, 'abcd');
    expect(confirm).toBeDisabled();
    await userEvent.type(reason, 'e');
    expect(confirm).toBeEnabled();
  });

  it('default duration 30 dana POSTs days: 30', async () => {
    const dialog = await openPauseModal();
    await userEvent.type(within(dialog).getByRole('textbox'), 'zloupotreba naloga');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Pauziraj nalog' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/buyers/${B1}/ban`, {
        method: 'POST',
        body: { reason: 'zloupotreba naloga', days: 30 },
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('Trajno POSTs WITHOUT days', async () => {
    const dialog = await openPauseModal();
    await userEvent.type(within(dialog).getByRole('textbox'), 'zloupotreba naloga');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Trajno' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Pauziraj nalog' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/buyers/${B1}/ban`, {
        method: 'POST',
        body: { reason: 'zloupotreba naloga' },
      }),
    );
  });

  it('shows the generic action error inside the modal on a failed POST', async () => {
    mockApi({ mutationError: new ApiError('UNKNOWN', 500) });
    const dialog = await openPauseModal();
    await userEvent.type(within(dialog).getByRole('textbox'), 'zloupotreba naloga');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Pauziraj nalog' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Ne mogu da sačuvam promenu. Pokušaj ponovo.',
    );
  });
});
