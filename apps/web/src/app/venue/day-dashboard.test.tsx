import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { renderWithProviders } from '../../test/render';
import { DayDashboard } from './day-dashboard';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const VENUE_ID = '0192f0c0-0000-7000-8000-00000000000a';

function isoIn(minutesFromNow: number): string {
  return new Date(Date.now() + minutesFromNow * 60_000).toISOString();
}

interface OfferOverrides {
  id?: string;
  category?: 'STANDARD' | 'PREMIUM' | 'GURMAN';
  bagCountTotal?: number;
  bagCountRemaining?: number;
  price?: number;
  status?: 'PUBLISHED' | 'CLOSED';
  windowStartUtc?: string;
  windowEndUtc?: string;
}

function offerWire(overrides: OfferOverrides = {}) {
  return {
    id: '0192f0c0-0000-7000-8000-00000000000b',
    venueId: VENUE_ID,
    category: 'STANDARD',
    date: '2026-07-03',
    bagCountTotal: 5,
    bagCountRemaining: 3,
    price: 400,
    windowStartUtc: isoIn(60),
    windowEndUtc: isoIn(120),
    status: 'PUBLISHED',
    ...overrides,
  };
}

interface ReservationOverrides {
  id?: string;
  code?: string;
  status?: string;
  windowStartUtc?: string;
  windowEndUtc?: string;
  noShowDeadlineUtc?: string;
  dailyOfferId?: string;
  category?: 'STANDARD' | 'PREMIUM' | 'GURMAN';
  price?: number;
  buyerName?: string;
  buyerPhoneMasked?: string;
}

function reservationWire(overrides: ReservationOverrides = {}) {
  return {
    id: '0192f0c0-0000-7000-8000-00000000000c',
    code: '1234',
    status: 'RESERVED',
    collectedVia: null,
    swipeAt: null,
    createdAt: isoIn(-120),
    windowStartUtc: isoIn(60),
    windowEndUtc: isoIn(120),
    noShowDeadlineUtc: isoIn(180),
    // Each row carries its offer linkage (defaults match offerWire).
    dailyOfferId: '0192f0c0-0000-7000-8000-00000000000b',
    category: 'STANDARD',
    price: 400,
    buyerName: 'Ana Anić',
    buyerPhoneMasked: '+3816•••••67',
    ...overrides,
  };
}

/** Route the mocked transport by path — the component wires real react-query. */
function mockDay({
  offers = [offerWire()],
  reservations = [reservationWire()],
  lookups = [] as ReturnType<typeof reservationWire>[],
} = {}) {
  apiFetchMock.mockImplementation((path: string): Promise<unknown> => {
    if (path.includes('/daily-offers')) return Promise.resolve(offers);
    if (path.includes('?code=') || path.includes('?phoneSuffix=')) {
      return Promise.resolve(lookups);
    }
    if (path.includes('/reservations')) return Promise.resolve(reservations);
    if (path.includes('/notes')) return Promise.resolve([]);
    return Promise.resolve(undefined);
  });
}

beforeEach(() => {
  apiFetchMock.mockReset();
});

describe('DayDashboard — offer hero', () => {
  it('shows the real day state: remaining bags, status pill, price, counts', async () => {
    mockDay({
      reservations: [
        reservationWire(),
        reservationWire({ id: '0192f0c0-0000-7000-8000-00000000000d', code: '2222' }),
        reservationWire({
          id: '0192f0c0-0000-7000-8000-00000000000e',
          code: '3333',
          status: 'COLLECTED',
        }),
      ],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    expect((await screen.findAllByText('3')).length).toBeGreaterThan(0); // hero remaining (also a keypad key)
    expect(screen.getByText('Objavljeno')).toBeInTheDocument();
    expect(screen.getByText('400')).toBeInTheDocument(); // price (RSD suffix separate)
    // Live counts: 2 waiting, 1 collected.
    expect(screen.getByText('čeka')).toBeInTheDocument();
    expect(screen.getByText('preuzeto')).toBeInTheDocument();
  });

  it('shows Rasprodato when published but no bags remain', async () => {
    mockDay({ offers: [offerWire({ bagCountRemaining: 0 })], reservations: [] });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);
    expect(await screen.findByText('Rasprodato')).toBeInTheDocument();
  });

  it('two category offers render two hero sections with their category names', async () => {
    mockDay({
      offers: [
        offerWire(),
        offerWire({
          id: '0192f0c0-0000-7000-8000-00000000009b',
          category: 'GURMAN',
          bagCountTotal: 2,
          bagCountRemaining: 1,
          price: 800,
        }),
      ],
      reservations: [],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    expect(await screen.findByText('Standard kesa')).toBeInTheDocument();
    expect(screen.getByText('Gurman kesa')).toBeInTheDocument();
    // Each hero shows its own price and stepper/close controls.
    expect(screen.getByText('400')).toBeInTheDocument();
    expect(screen.getByText('800')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Zatvori danas/ })).toHaveLength(2);
    // Raw enum values never reach the UI.
    expect(screen.queryByText('GURMAN')).not.toBeInTheDocument();
    expect(screen.queryByText('STANDARD')).not.toBeInTheDocument();
  });

  it('cash register: each row names the bag category and the price to ring up', async () => {
    mockDay({
      reservations: [
        reservationWire(),
        reservationWire({
          id: '0192f0c0-0000-7000-8000-00000000000d',
          code: '5678',
          dailyOfferId: '0192f0c0-0000-7000-8000-00000000009b',
          category: 'GURMAN',
          price: 800,
        }),
      ],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    expect(await screen.findByText('Standard kesa · 400 RSD')).toBeInTheDocument();
    expect(screen.getByText('Gurman kesa · 800 RSD')).toBeInTheDocument();
  });

  it('shows the empty state when today has no offer', async () => {
    mockDay({ offers: [], reservations: [] });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);
    expect(await screen.findByText('Danas nema ponude.')).toBeInTheDocument();
  });

  it('empty state offers an ad-hoc publish for today (off-schedule day)', async () => {
    const user = userEvent.setup();
    mockDay({ offers: [], reservations: [] });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    await user.click(await screen.findByRole('button', { name: 'Objavi ponudu za danas' }));
    expect(apiFetchMock).toHaveBeenCalledWith(
      `/venues/${VENUE_ID}/daily-offers`,
      expect.objectContaining({ method: 'POST', body: {} }),
    );
  });
});

describe('DayDashboard — reservations list', () => {
  it('an open-window reservation offers Preuzeto but not yet Nije preuzeto (S4)', async () => {
    mockDay({
      reservations: [reservationWire({ windowStartUtc: isoIn(-30), windowEndUtc: isoIn(30) })],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    const list = await screen.findByRole('list');
    expect(within(list).getByRole('button', { name: 'Preuzeto' })).toBeInTheDocument();
    expect(within(list).queryByRole('button', { name: 'Nije preuzeto' })).not.toBeInTheDocument();
  });

  it('after windowEnd the no-show action appears with a live countdown to the deadline', async () => {
    mockDay({
      reservations: [
        reservationWire({
          windowStartUtc: isoIn(-90),
          windowEndUtc: isoIn(-10),
          noShowDeadlineUtc: isoIn(50),
        }),
      ],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    expect(await screen.findByRole('button', { name: 'Nije preuzeto' })).toBeInTheDocument();
    // The countdown names its target: the absolute grace deadline + time left.
    expect(
      screen.getByText(/Preuzimanje moguće do \d{1,2}:\d{2} \(još \d{2}:\d{2}\)/),
    ).toBeInTheDocument();
  });

  it('a waiting row past its grace deadline shows the auto-close note, no actions, and leaves Čeka', async () => {
    mockDay({
      offers: [offerWire({ windowStartUtc: isoIn(-180), windowEndUtc: isoIn(-120) })],
      reservations: [
        reservationWire({
          windowStartUtc: isoIn(-180),
          windowEndUtc: isoIn(-120),
          noShowDeadlineUtc: isoIn(-60),
        }),
      ],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    expect(
      await screen.findByText('Zatvara se automatski — računa se kao prodato'),
    ).toBeInTheDocument();
    const list = screen.getByRole('list');
    expect(within(list).queryByRole('button', { name: 'Preuzeto' })).not.toBeInTheDocument();
    expect(within(list).queryByRole('button', { name: 'Nije preuzeto' })).not.toBeInTheDocument();
    // The Čeka filter chip counts 0 — the row lives under Ostalo now.
    const waitingChip = screen.getByRole('button', { name: /Čeka/ });
    expect(within(waitingChip).getByText('0')).toBeInTheDocument();
  });

  it('after the window, once nothing is actionable, the header pill says the day is finished (N3)', async () => {
    mockDay({
      offers: [offerWire({ windowStartUtc: isoIn(-180), windowEndUtc: isoIn(-120) })],
      reservations: [
        reservationWire({
          status: 'COLLECTED',
          windowStartUtc: isoIn(-180),
          windowEndUtc: isoIn(-120),
          noShowDeadlineUtc: isoIn(-60),
        }),
      ],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);
    expect(await screen.findByText('Dan završen')).toBeInTheDocument();
  });

  it('the stepper cannot drop the total below today’s committed bags (N2)', async () => {
    mockDay({
      offers: [offerWire({ bagCountTotal: 4, bagCountRemaining: 1 })],
      reservations: [
        reservationWire(), // RESERVED (active)
        reservationWire({
          id: '0192f0c0-0000-7000-8000-000000000d01',
          code: '7001',
          status: 'COLLECTED',
        }),
        reservationWire({
          id: '0192f0c0-0000-7000-8000-000000000d02',
          code: '7002',
          status: 'NO_SHOW',
        }),
        reservationWire({
          id: '0192f0c0-0000-7000-8000-000000000d03',
          code: '7003',
          status: 'AUTO_CLOSED',
        }),
      ],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    // committed = 4 (1 waiting + 1 collected + 1 no-show + 1 auto-closed) and
    // the total is 4 → lowering is blocked.
    const minus = await screen.findByRole('button', { name: 'Ukloni kesu' });
    expect(minus).toBeDisabled();
  });

  it('renders semantic status labels, never raw enums', async () => {
    mockDay({
      reservations: [
        reservationWire({ status: 'NO_SHOW' }),
        reservationWire({
          id: '0192f0c0-0000-7000-8000-00000000000f',
          code: '9999',
          status: 'CANCELLED_LATE',
        }),
      ],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    expect(await screen.findByText('Otkazano kasno')).toBeInTheDocument();
    expect(screen.queryByText('NO_SHOW')).not.toBeInTheDocument();
    expect(screen.queryByText('CANCELLED_LATE')).not.toBeInTheDocument();
  });
});

describe('DayDashboard — close today', () => {
  it('with waiting reservations the confirm warns and opens the cancel-reason dialog', async () => {
    const user = userEvent.setup();
    mockDay({
      reservations: [
        reservationWire(),
        reservationWire({ id: '0192f0c0-0000-7000-8000-00000000000d', code: '2222' }),
        reservationWire({
          id: '0192f0c0-0000-7000-8000-00000000000e',
          code: '3333',
          status: 'COLLECTED',
        }),
      ],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    await user.click(await screen.findByRole('button', { name: /Zatvori danas/ }));
    // Two intents, two options: soft close (keep) and destructive close (cancel).
    expect(
      await screen.findByRole('button', { name: 'Zatvori za nove — rezervacije ostaju' }),
    ).toBeInTheDocument();
    const confirm = screen.getByRole('button', {
      name: 'Zatvori i otkaži rezervacije (2)',
    });
    await user.click(confirm);

    // The destructive close no longer mutates immediately — it opens the
    // reason dialog and only sends the PATCH once a reason is picked.
    await user.click(await screen.findByRole('radio', { name: 'Danas nema viška' }));
    await user.click(screen.getByRole('button', { name: 'Zatvori i otkaži' }));

    expect(apiFetchMock).toHaveBeenCalledWith(
      '/daily-offers/0192f0c0-0000-7000-8000-00000000000b',
      expect.objectContaining({
        method: 'PATCH',
        body: {
          bagCountTotal: 0,
          cancelReservations: true,
          cancelReason: 'NO_SURPLUS_TODAY',
        },
      }),
    );
  });

  it('the cancel-reason dialog requires a note for OTHER before it will close+cancel', async () => {
    const user = userEvent.setup();
    mockDay({
      reservations: [
        reservationWire(),
        reservationWire({ id: '0192f0c0-0000-7000-8000-00000000000d', code: '2222' }),
      ],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    await user.click(await screen.findByRole('button', { name: /Zatvori danas/ }));
    await user.click(screen.getByRole('button', { name: 'Zatvori i otkaži rezervacije (2)' }));
    await user.click(await screen.findByRole('radio', { name: 'Drugo' }));

    const submit = screen.getByRole('button', { name: 'Zatvori i otkaži' });
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText('Napomena'), 'Cev je pukla u kuhinji.');
    expect(submit).not.toBeDisabled();
    await user.click(submit);

    expect(apiFetchMock).toHaveBeenCalledWith(
      '/daily-offers/0192f0c0-0000-7000-8000-00000000000b',
      expect.objectContaining({
        method: 'PATCH',
        body: {
          bagCountTotal: 0,
          cancelReservations: true,
          cancelReason: 'OTHER',
          cancelNote: 'Cev je pukla u kuhinji.',
        },
      }),
    );
  });

  it('with waiting reservations the soft close keeps them and only stops new ones', async () => {
    const user = userEvent.setup();
    mockDay({
      reservations: [
        reservationWire(),
        reservationWire({ id: '0192f0c0-0000-7000-8000-00000000000d', code: '2222' }),
      ],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    await user.click(await screen.findByRole('button', { name: /Zatvori danas/ }));
    await user.click(
      await screen.findByRole('button', { name: 'Zatvori za nove — rezervacije ostaju' }),
    );

    expect(apiFetchMock).toHaveBeenCalledWith(
      '/daily-offers/0192f0c0-0000-7000-8000-00000000000b',
      expect.objectContaining({ method: 'PATCH', body: { bagCountTotal: 0 } }),
    );
  });

  it('with nothing waiting the close stays a plain adjust to zero', async () => {
    const user = userEvent.setup();
    mockDay({
      reservations: [
        reservationWire({
          id: '0192f0c0-0000-7000-8000-00000000000e',
          code: '3333',
          status: 'COLLECTED',
        }),
      ],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    await user.click(await screen.findByRole('button', { name: /Zatvori danas/ }));
    await user.click(await screen.findByRole('button', { name: 'Potvrdi zatvaranje' }));

    expect(apiFetchMock).toHaveBeenCalledWith(
      '/daily-offers/0192f0c0-0000-7000-8000-00000000000b',
      expect.objectContaining({ method: 'PATCH', body: { bagCountTotal: 0 } }),
    );
  });
});

describe('DayDashboard — per-category counts', () => {
  const GURMAN_OFFER = '0192f0c0-0000-7000-8000-00000000009b';

  /** 2 waiting on STANDARD (2/2 committed), 1 waiting on GURMAN (1/2). */
  function mockTwoCategoryDay() {
    mockDay({
      offers: [
        offerWire({ bagCountTotal: 2, bagCountRemaining: 0 }),
        offerWire({
          id: GURMAN_OFFER,
          category: 'GURMAN',
          bagCountTotal: 2,
          bagCountRemaining: 1,
          price: 800,
        }),
      ],
      reservations: [
        reservationWire(),
        reservationWire({ id: '0192f0c0-0000-7000-8000-00000000000d', code: '2222' }),
        reservationWire({
          id: '0192f0c0-0000-7000-8000-00000000000e',
          code: '3333',
          dailyOfferId: GURMAN_OFFER,
          category: 'GURMAN',
          price: 800,
        }),
      ],
    });
  }

  async function heroOf(categoryLabel: string): Promise<HTMLElement> {
    const badge = await screen.findByText(categoryLabel);
    const hero = badge.closest('.zc-hero');
    if (!(hero instanceof HTMLElement)) throw new Error(`no hero for ${categoryLabel}`);
    return hero;
  }

  function statTile(hero: HTMLElement, label: string): HTMLElement {
    const tile = within(hero).getByText(label).parentElement;
    if (!(tile instanceof HTMLElement)) throw new Error(`no "${label}" tile`);
    return tile;
  }

  it('each hero shows ITS OWN waiting/collected/no-show numbers, not the day totals', async () => {
    mockTwoCategoryDay();
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    const standard = await heroOf('Standard kesa');
    const gurman = await heroOf('Gurman kesa');
    expect(statTile(standard, 'čeka').textContent).toBe('2čeka');
    expect(statTile(gurman, 'čeka').textContent).toBe('1čeka');
    expect(statTile(gurman, 'preuzeto').textContent).toBe('0preuzeto');
  });

  it('close-and-cancel on the GURMAN hero warns with ITS waiting count (1), never the day total (3)', async () => {
    const user = userEvent.setup();
    mockTwoCategoryDay();
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    const gurman = await heroOf('Gurman kesa');
    await user.click(within(gurman).getByRole('button', { name: /Zatvori danas/ }));
    expect(
      await within(gurman).findByRole('button', { name: 'Zatvori i otkaži rezervacije (1)' }),
    ).toBeInTheDocument();
    expect(
      within(gurman).queryByRole('button', { name: 'Zatvori i otkaži rezervacije (3)' }),
    ).not.toBeInTheDocument();
  });

  it('the stepper floor is per category: full STANDARD is blocked, GURMAN with slack can drop', async () => {
    mockTwoCategoryDay();
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    const standard = await heroOf('Standard kesa');
    const gurman = await heroOf('Gurman kesa');
    // STANDARD: total 2, committed 2 → lowering is blocked.
    expect(within(standard).getByRole('button', { name: 'Ukloni kesu' })).toBeDisabled();
    // GURMAN: total 2, committed 1 → can drop to 1.
    expect(within(gurman).getByRole('button', { name: 'Ukloni kesu' })).not.toBeDisabled();
  });
});

describe('DayDashboard — reservation list', () => {
  it('shows the buyer name on each row', async () => {
    mockDay({ reservations: [reservationWire({ buyerName: 'Vera Verić' })] });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);
    expect(await screen.findByText('Vera Verić')).toBeInTheDocument();
  });

  it('a waiting row can be venue-cancelled with a reason', async () => {
    const user = userEvent.setup();
    mockDay({
      reservations: [reservationWire({ windowStartUtc: isoIn(-30), windowEndUtc: isoIn(30) })],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    await user.click(await screen.findByRole('button', { name: 'Otkaži rezervaciju' }));
    await user.click(await screen.findByRole('radio', { name: 'Lokal je zatvoren' }));

    apiFetchMock.mockImplementation((path: string, options?: { method?: string }) => {
      if (options?.method === 'POST' && path.includes('/venue-cancel')) {
        return Promise.resolve(reservationWire({ status: 'CANCELLED_BY_VENUE' }));
      }
      if (path.includes('/daily-offers')) return Promise.resolve([offerWire()]);
      if (path.includes('/reservations')) return Promise.resolve([reservationWire()]);
      return Promise.resolve(undefined);
    });

    await user.click(screen.getByRole('button', { name: 'Potvrdi otkazivanje' }));

    expect(apiFetchMock).toHaveBeenCalledWith(
      '/reservations/0192f0c0-0000-7000-8000-00000000000c/venue-cancel',
      expect.objectContaining({
        method: 'POST',
        body: { reason: 'VENUE_CLOSED' },
      }),
    );
  });
});

describe('DayDashboard — pickup', () => {
  it('a full 4-digit code looks the reservation up server-side and confirms via VENUE_CODE', async () => {
    const user = userEvent.setup();
    mockDay({ reservations: [], lookups: [reservationWire({ code: '4321' })] });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    // Physical-keyboard entry: the window listener catches digits.
    await screen.findByRole('group', { name: 'Kod rezervacije' });
    await user.keyboard('4321');

    // The signature confirm inside the pickup panel.
    const confirm = await screen.findByTestId('pickup-confirm');
    expect(apiFetchMock).toHaveBeenCalledWith(
      expect.stringContaining(`/venues/${VENUE_ID}/reservations?code=4321`),
    );

    await user.click(confirm);
    expect(apiFetchMock).toHaveBeenCalledWith(
      '/reservations/0192f0c0-0000-7000-8000-00000000000c/confirm',
      expect.objectContaining({ body: { collectedVia: 'VENUE_CODE' } }),
    );
  });

  it('cash register: the code match shows the bag category and price in large type before confirming', async () => {
    const user = userEvent.setup();
    mockDay({
      reservations: [],
      lookups: [
        reservationWire({
          code: '4321',
          dailyOfferId: '0192f0c0-0000-7000-8000-00000000009b',
          category: 'GURMAN',
          price: 800,
        }),
      ],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    await screen.findByRole('group', { name: 'Kod rezervacije' });
    await user.keyboard('4321');

    // The worker reads WHICH bag to hand over and what to ring up before
    // tapping „Označi preuzeto".
    expect(await screen.findByText('Gurman kesa — 800 RSD')).toBeInTheDocument();
    expect(screen.getByTestId('pickup-confirm')).toBeInTheDocument();
  });

  it('says so when nothing matches', async () => {
    const user = userEvent.setup();
    mockDay({ reservations: [], lookups: [] });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    // On-screen keypad entry (wait for the console to load first).
    await screen.findByRole('group', { name: 'Kod rezervacije' });
    for (const digit of ['0', '0', '0', '0']) {
      await user.click(screen.getAllByRole('button', { name: digit })[0] as HTMLElement);
    }
    expect(await screen.findByText('Kod 0000 nije pronađen.')).toBeInTheDocument();
    expect(screen.getByText('Proveri cifre sa kupcem.')).toBeInTheDocument();
  });

  it('phone-suffix lookup shows buyer names + masked phones to disambiguate collisions (S9)', async () => {
    const user = userEvent.setup();
    mockDay({
      reservations: [],
      lookups: [
        reservationWire({
          id: '0192f0c0-0000-7000-8000-00000000001a',
          code: '4321',
          buyerName: 'Ana Anić',
          buyerPhoneMasked: '+3816•••••11',
        }),
        reservationWire({
          id: '0192f0c0-0000-7000-8000-00000000001b',
          code: '8899',
          buyerName: 'Bojan Bojanić',
          buyerPhoneMasked: '+3816•••••11',
          dailyOfferId: '0192f0c0-0000-7000-8000-00000000009b',
          category: 'GURMAN',
          price: 800,
        }),
      ],
    });
    renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);

    await user.click(await screen.findByRole('button', { name: 'Telefon' }));
    await user.type(screen.getByLabelText('Broj telefona kupca'), '1111');
    await user.click(screen.getByRole('button', { name: 'Pronađi' }));

    // Both same-suffix results are distinguishable by name — the S9 point.
    expect(await screen.findByText('Ana Anić')).toBeInTheDocument();
    expect(screen.getByText('Bojan Bojanić')).toBeInTheDocument();
    expect(screen.getAllByText('+3816•••••11')).toHaveLength(2);
    // Kasa: each result also identifies the bag + price to ring up.
    expect(screen.getByText('Standard kesa · 400 RSD')).toBeInTheDocument();
    expect(screen.getByText('Gurman kesa · 800 RSD')).toBeInTheDocument();
  });
});

describe('DayDashboard — a11y', () => {
  it('has no axe violations in the composed state', async () => {
    mockDay();
    const { container } = renderWithProviders(<DayDashboard venueId={VENUE_ID} venues={[]} />);
    await screen.findByText('Objavljeno');
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
