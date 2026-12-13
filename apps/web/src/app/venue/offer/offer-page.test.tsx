import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { renderWithProviders } from '../../../test/render';
import { OfferSection } from './offer-page';

vi.mock('../../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const CHAIN_ID = '0192f0c0-0000-7000-8000-0000000000c1';
const V1 = '0192f0c0-0000-7000-8000-0000000000a1';
const V2 = '0192f0c0-0000-7000-8000-0000000000a2';
const CHAIN_TPL = '0192f0c0-0000-7000-8000-0000000000t1';
const OWN_TPL = '0192f0c0-0000-7000-8000-0000000000t2';

const me = {
  id: '0192f0c0-0000-7000-8000-0000000000e1',
  email: 'owner@x.test',
  name: 'Nikola',
  role: 'CHAIN_OWNER' as const,
  chainId: CHAIN_ID,
  chainName: 'Pekara Primer',
  avatarUrl: null,
  venues: [],
};

function venue(id: string, name: string) {
  return {
    id,
    name,
    type: 'BAKERY',
    address: 'A',
    lat: 44,
    lng: 20,
    status: 'ACTIVE',
  };
}

const chainTemplateWire = {
  id: CHAIN_TPL,
  chainId: CHAIN_ID,
  venueId: null,
  daysOfWeek: [1, 2, 3, 4, 5],
  windowStartLocal: '19:30',
  windowEndLocal: '20:30',
  active: true,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  // The category ladder carried by every template row.
  lines: [{ category: 'STANDARD', bagCount: 3, price: 400 }],
};

const ownTemplateWire = {
  ...chainTemplateWire,
  id: OWN_TPL,
  chainId: null,
  venueId: V2,
  daysOfWeek: [6, 7],
  windowStartLocal: '18:00',
  windowEndLocal: '19:00',
  lines: [{ category: 'GURMAN', bagCount: 6, price: 800 }],
};

/** What GET /bag-categories serves (the seeded platform ranges). */
const bagCategoriesWire = [
  { category: 'STANDARD', minPrice: 200, maxPrice: 500 },
  { category: 'PREMIUM', minPrice: 501, maxPrice: 700 },
  { category: 'GURMAN', minPrice: 701, maxPrice: 1000 },
];

interface MockState {
  detail: Record<string, { usesChainDefault: boolean; publishingPaused?: boolean }>;
  templates: Record<string, unknown[]>;
}

function mockOffer(state: MockState) {
  apiFetchMock.mockImplementation(
    (path: string, options?: { method?: string }): Promise<unknown> => {
      const method = options?.method ?? 'GET';
      if (path === '/bag-categories' && method === 'GET') {
        return Promise.resolve(bagCategoriesWire);
      }
      const templateMatch = /^\/venues\/([^/]+)\/offer-templates$/.exec(path);
      if (templateMatch && method === 'GET') {
        return Promise.resolve(state.templates[templateMatch[1] ?? ''] ?? []);
      }
      const detailMatch = /^\/venues\/([^/]+)$/.exec(path);
      if (detailMatch && method === 'GET') {
        const detail = state.detail[detailMatch[1] ?? ''] ?? { usesChainDefault: true };
        return Promise.resolve({
          id: detailMatch[1],
          chainId: CHAIN_ID,
          name: 'X',
          type: 'BAKERY',
          address: 'A',
          lat: 44,
          lng: 20,
          fiscalArticleName: 'Klopino kesa',
          status: 'ACTIVE',
          publishingPaused: false,
          deactivated: false,
          collectedBagsTotal: 0,
          ...detail,
        });
      }
      if (method === 'POST' && path.endsWith('/offer-templates')) {
        return Promise.resolve({ ...chainTemplateWire, id: OWN_TPL, chainId: null, venueId: V1 });
      }
      return Promise.resolve(undefined);
    },
  );
}

const twoVenues = {
  detail: {
    [V1]: { usesChainDefault: true },
    [V2]: { usesChainDefault: false },
  },
  templates: {
    [V1]: [chainTemplateWire],
    [V2]: [chainTemplateWire, ownTemplateWire],
  },
};

beforeEach(() => {
  apiFetchMock.mockReset();
});

/** Type into a segmented react-aria time field: focus the hour segment, then
 * stream digits — auto-advance carries them into the minute segment. */
async function typeTime(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  name: string,
  digits: string,
) {
  const group = within(dialog).getByRole('group', { name });
  const hourSegment = within(group).getAllByRole('spinbutton')[0];
  if (!hourSegment) throw new Error('hour segment missing');
  await user.click(hourSegment);
  await user.keyboard(digits);
}

describe('OfferSection — chain default + venue sources', () => {
  it('shows the chain-default template and per-venue source badges, no raw enums', async () => {
    mockOffer(twoVenues);
    renderWithProviders(
      <OfferSection venues={[venue(V1, 'Vračar'), venue(V2, 'Stari grad')]} me={me} />,
    );

    // Chain default hero: category line + window (also echoed in venue rows).
    expect((await screen.findAllByText('Standard kesa')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/19:30\s*–\s*20:30/).length).toBeGreaterThan(0);

    // v1 publishes from the chain, v2 from its own override (GURMAN line).
    const v1Row = (await screen.findByText('Vračar')).closest('li') as HTMLElement;
    expect(within(v1Row).getByText('Lanac')).toBeInTheDocument();
    const v2Row = screen.getByText('Stari grad').closest('li') as HTMLElement;
    expect(within(v2Row).getByText('Sopstvena')).toBeInTheDocument();
    expect(within(v2Row).getByText(/Gurman kesa/)).toBeInTheDocument();

    expect(screen.queryByText('CHAIN_FALLBACK')).not.toBeInTheDocument();
    expect(screen.queryByText('BAKERY')).not.toBeInTheDocument();
    // Raw category enums never reach the UI either.
    expect(screen.queryByText('STANDARD')).not.toBeInTheDocument();
    expect(screen.queryByText('GURMAN')).not.toBeInTheDocument();
  });

  it('warns about the defensive fallback (opted out, no override)', async () => {
    mockOffer({
      detail: { [V1]: { usesChainDefault: false } },
      templates: { [V1]: [chainTemplateWire] },
    });
    renderWithProviders(<OfferSection venues={[venue(V1, 'Vračar')]} me={me} />);
    expect(await screen.findByText(/objavljuje iz lanca/i)).toBeInTheDocument();
  });
});

describe('OfferSection — create own offer', () => {
  it('prefills the wizard from the chain default; save POSTs the override then flips the source', async () => {
    const user = userEvent.setup();
    mockOffer(twoVenues);
    renderWithProviders(<OfferSection venues={[venue(V1, 'Vračar')]} me={me} />);

    await user.click(await screen.findByRole('button', { name: 'Napravi sopstvenu' }));
    const dialog = await screen.findByRole('dialog');
    // Prefill from the chain default: its STANDARD line fills that slot;
    // times render 24h regardless of browser locale.
    expect(within(dialog).getByRole('button', { name: 'Standard kesa' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(dialog).getByLabelText('Broj kesa')).toHaveValue('3');
    expect(within(dialog).getByLabelText('Cena po kesi (RSD)')).toHaveValue('400');
    expect(within(dialog).getByRole('group', { name: 'Preuzimanje do' })).toHaveTextContent(
      '20:30',
    );
    // The forward-only rule is stated, not guessed: today's offer is a snapshot.
    expect(
      within(dialog).getByText(
        'Važi od sledećeg objavljivanja — današnja ponuda i rezervacije se ne menjaju.',
      ),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/venues/${V1}/offer-templates`,
        expect.objectContaining({
          method: 'POST',
          body: expect.objectContaining({
            lines: [{ category: 'STANDARD', bagCount: 3, price: 400 }],
          }),
        }),
      );
    });
    // The legacy trio never leaves the dialog any more.
    const postCall = apiFetchMock.mock.calls.find(
      ([path, options]) =>
        path === `/venues/${V1}/offer-templates` &&
        (options as { method?: string } | undefined)?.method === 'POST',
    );
    const postBody = (postCall?.[1] as { body?: Record<string, unknown> } | undefined)?.body;
    expect(postBody).not.toHaveProperty('categoryLabel');
    expect(postBody).not.toHaveProperty('bagCount');
    expect(postBody).not.toHaveProperty('price');
    // The source flips AFTER the override exists (safe intermediate state).
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/venues/${V1}`,
        expect.objectContaining({ method: 'PATCH', body: { usesChainDefault: false } }),
      );
    });
  });

  it('accepts an arbitrary-minute window (19:38–20:19) — no step restriction', async () => {
    const user = userEvent.setup();
    mockOffer(twoVenues);
    renderWithProviders(<OfferSection venues={[venue(V1, 'Vračar')]} me={me} />);

    await user.click(await screen.findByRole('button', { name: 'Napravi sopstvenu' }));
    const dialog = await screen.findByRole('dialog');
    await typeTime(user, dialog, 'Preuzimanje od', '1938');
    await typeTime(user, dialog, 'Preuzimanje do', '2019');
    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/venues/${V1}/offer-templates`,
        expect.objectContaining({
          method: 'POST',
          body: expect.objectContaining({
            windowStartLocal: '19:38',
            windowEndLocal: '20:19',
          }),
        }),
      );
    });
  });

  it('cannot produce an impossible time — hours clamp to 0–23, minutes to 0–59', async () => {
    const user = userEvent.setup();
    mockOffer(twoVenues);
    renderWithProviders(<OfferSection venues={[venue(V1, 'Vračar')]} me={me} />);

    await user.click(await screen.findByRole('button', { name: 'Napravi sopstvenu' }));
    const dialog = await screen.findByRole('dialog');
    await typeTime(user, dialog, 'Preuzimanje od', '7988');
    const start = within(dialog).getByRole('group', { name: 'Preuzimanje od' });
    expect(start.textContent ?? '').toMatch(/([01]\d|2[0-3]):[0-5]\d/);
  });

  it('surfaces a field error on an inverted window and does not call the API', async () => {
    const user = userEvent.setup();
    mockOffer(twoVenues);
    renderWithProviders(<OfferSection venues={[venue(V1, 'Vračar')]} me={me} />);

    await user.click(await screen.findByRole('button', { name: 'Napravi sopstvenu' }));
    const dialog = await screen.findByRole('dialog');
    await typeTime(user, dialog, 'Preuzimanje do', '1000');
    expect(within(dialog).getByRole('group', { name: 'Preuzimanje do' })).toHaveTextContent(
      '10:00',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));

    expect(
      await within(dialog).findByText('Kraj prozora mora biti posle početka.'),
    ).toBeInTheDocument();
    expect(apiFetchMock).not.toHaveBeenCalledWith(
      `/venues/${V1}/offer-templates`,
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('renders the publish-time field (default 10:00) and submits an edited value', async () => {
    const user = userEvent.setup();
    mockOffer(twoVenues);
    renderWithProviders(<OfferSection venues={[venue(V1, 'Vračar')]} me={me} />);

    await user.click(await screen.findByRole('button', { name: 'Napravi sopstvenu' }));
    const dialog = await screen.findByRole('dialog');
    const publishGroup = within(dialog).getByRole('group', { name: 'Vreme objave' });
    expect(publishGroup).toHaveTextContent('10');

    const hourSegment = within(publishGroup).getAllByRole('spinbutton')[0];
    if (!hourSegment) throw new Error('hour segment missing');
    await user.click(hourSegment);
    await user.keyboard('09');

    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/venues/${V1}/offer-templates`,
        expect.objectContaining({
          method: 'POST',
          body: expect.objectContaining({ publishTimeLocal: '09:00' }),
        }),
      );
    });
  });
});

describe('OfferSection — switch back to the chain', () => {
  it('Vrati na lanac PATCHes usesChainDefault true and keeps the override', async () => {
    const user = userEvent.setup();
    mockOffer(twoVenues);
    renderWithProviders(<OfferSection venues={[venue(V2, 'Stari grad')]} me={me} />);

    await user.click(await screen.findByRole('button', { name: 'Vrati na lanac' }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/venues/${V2}`,
        expect.objectContaining({ method: 'PATCH', body: { usesChainDefault: true } }),
      );
    });
    expect(apiFetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/offer-templates/'),
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});

describe('OfferSection — publishing pause (the owner switch)', () => {
  it('pausing PATCHes publishingPaused and a paused venue shows the badge + resume', async () => {
    const user = userEvent.setup();
    mockOffer(twoVenues);
    renderWithProviders(<OfferSection venues={[venue(V1, 'Vračar')]} me={me} />);

    await user.click(await screen.findByRole('button', { name: 'Pauziraj objavljivanje' }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/venues/${V1}`,
        expect.objectContaining({ method: 'PATCH', body: { publishingPaused: true } }),
      );
    });
  });

  it('a paused venue shows "Pauzirano" and offers resume instead', async () => {
    mockOffer({
      detail: { [V1]: { usesChainDefault: true, publishingPaused: true } },
      templates: { [V1]: [chainTemplateWire] },
    });
    renderWithProviders(<OfferSection venues={[venue(V1, 'Vračar')]} me={me} />);

    expect(await screen.findByText('Pauzirano')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nastavi objavljivanje' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Pauziraj objavljivanje' }),
    ).not.toBeInTheDocument();
  });
});

describe('OfferSection — manual publish mode', () => {
  it('renders the „Ručno" badge for a MANUAL chain default', async () => {
    mockOffer({
      detail: { [V1]: { usesChainDefault: true } },
      templates: { [V1]: [{ ...chainTemplateWire, publishMode: 'MANUAL' }] },
    });
    renderWithProviders(<OfferSection venues={[venue(V1, 'Vračar')]} me={me} />);

    expect(await screen.findByText('Ručno')).toBeInTheDocument();
  });

  it('does not render the „Ručno" badge for an AUTO chain default', async () => {
    mockOffer({
      detail: { [V1]: { usesChainDefault: true } },
      templates: { [V1]: [{ ...chainTemplateWire, publishMode: 'AUTO' }] },
    });
    renderWithProviders(<OfferSection venues={[venue(V1, 'Vračar')]} me={me} />);

    await screen.findAllByText('Standard kesa');
    expect(screen.queryByText('Ručno')).not.toBeInTheDocument();
  });
});

describe('OfferSection — bags (category slots)', () => {
  async function openCreateDialog(user: ReturnType<typeof userEvent.setup>) {
    renderWithProviders(<OfferSection venues={[venue(V1, 'Vračar')]} me={me} />);
    await user.click(await screen.findByRole('button', { name: 'Napravi sopstvenu' }));
    return screen.findByRole('dialog');
  }

  it('renders the three category rows as toggle chips (only STANDARD pressed)', async () => {
    const user = userEvent.setup();
    mockOffer(twoVenues);
    const dialog = await openCreateDialog(user);

    expect(within(dialog).getByRole('button', { name: 'Standard kesa' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(dialog).getByRole('button', { name: 'Premium kesa' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(within(dialog).getByRole('button', { name: 'Gurman kesa' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('toggling GURMAN on reveals its count/price fields and the range hint', async () => {
    const user = userEvent.setup();
    mockOffer(twoVenues);
    const dialog = await openCreateDialog(user);

    // Only the STANDARD slot renders fields initially.
    expect(within(dialog).getAllByLabelText('Broj kesa')).toHaveLength(1);
    await user.click(within(dialog).getByRole('button', { name: 'Gurman kesa' }));
    expect(within(dialog).getAllByLabelText('Broj kesa')).toHaveLength(2);
    expect(within(dialog).getByText('Cena 701–1000 RSD')).toBeInTheDocument();
  });

  it('submitting GURMAN at 400 shows the per-slot range error and does not POST', async () => {
    const user = userEvent.setup();
    mockOffer(twoVenues);
    const dialog = await openCreateDialog(user);

    await user.click(within(dialog).getByRole('button', { name: 'Gurman kesa' }));
    const gurmanCount = within(dialog).getAllByLabelText('Broj kesa')[1] as HTMLElement;
    const gurmanPrice = within(dialog).getAllByLabelText('Cena po kesi (RSD)')[1] as HTMLElement;
    await user.type(gurmanCount, '1');
    await user.type(gurmanPrice, '400');
    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));

    expect(
      await within(dialog).findByText('Cena mora biti između 701 i 1000 RSD.'),
    ).toBeInTheDocument();
    expect(apiFetchMock).not.toHaveBeenCalledWith(
      `/venues/${V1}/offer-templates`,
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('a valid two-line draft submits ladder-ordered lines only', async () => {
    const user = userEvent.setup();
    mockOffer(twoVenues);
    const dialog = await openCreateDialog(user);

    await user.click(within(dialog).getByRole('button', { name: 'Gurman kesa' }));
    const gurmanCount = within(dialog).getAllByLabelText('Broj kesa')[1] as HTMLElement;
    const gurmanPrice = within(dialog).getAllByLabelText('Cena po kesi (RSD)')[1] as HTMLElement;
    await user.type(gurmanCount, '2');
    await user.type(gurmanPrice, '850');
    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/venues/${V1}/offer-templates`,
        expect.objectContaining({
          method: 'POST',
          body: expect.objectContaining({
            lines: [
              { category: 'STANDARD', bagCount: 3, price: 400 },
              { category: 'GURMAN', bagCount: 2, price: 850 },
            ],
          }),
        }),
      );
    });
  });
});

describe('OfferSection — roles', () => {
  it('a VENUE_OWNER sees the chain default read-only (no edit button)', async () => {
    mockOffer(twoVenues);
    renderWithProviders(
      <OfferSection venues={[venue(V1, 'Vračar')]} me={{ ...me, role: 'VENUE_OWNER' as const }} />,
    );
    expect((await screen.findAllByText('Standard kesa')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Izmeni ponudu lanca' })).not.toBeInTheDocument();
    expect(screen.getByText('Ponudu lanca menja vlasnik lanca.')).toBeInTheDocument();
  });
});

describe('OfferSection — a11y', () => {
  it('has no axe violations in the composed state', async () => {
    mockOffer(twoVenues);
    const { container } = renderWithProviders(
      <OfferSection venues={[venue(V1, 'Vračar'), venue(V2, 'Stari grad')]} me={me} />,
    );
    await screen.findAllByText('Standard kesa');
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
