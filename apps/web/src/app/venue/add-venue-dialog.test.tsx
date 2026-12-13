import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { renderWithProviders } from '../../test/render';
import { AddVenueDialog } from './add-venue-dialog';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});

// Leaflet needs real layout measurements jsdom can't give — the map is mocked
// to a placeholder; the picker's own logic (geolocation → fields) stays real.
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children?: unknown }) => (
    <div data-testid="map">{children as never}</div>
  ),
  TileLayer: () => null,
  Marker: () => null,
  useMapEvents: () => null,
}));

import { apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const VENUE_ID = '0192f0c0-0000-7000-8000-0000000000a1';

/** A chain-default template row (wire shape) with the given mode/active flags. */
function chainDefault(overrides: { active?: boolean; publishMode?: 'AUTO' | 'MANUAL' } = {}) {
  return {
    id: '0192f0c0-0000-7000-8000-0000000000d1',
    chainId: '0192f0c0-0000-7000-8000-0000000000c1',
    venueId: null,
    daysOfWeek: [1, 2, 3, 4, 5],
    windowStartLocal: '19:30',
    windowEndLocal: '20:30',
    publishTimeLocal: '10:00',
    active: overrides.active ?? true,
    publishMode: overrides.publishMode ?? 'AUTO',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    // Every template row carries its category lines on the wire.
    lines: [{ category: 'STANDARD', bagCount: 3, price: 400 }],
  };
}

/** Route the mock: the templates GET returns `rows`; anything else resolves. */
function mockTemplates(rows: unknown[]) {
  apiFetchMock.mockImplementation((url: string) => {
    if (url === `/venues/${VENUE_ID}/offer-templates`) return Promise.resolve(rows as never);
    return Promise.resolve(undefined as never);
  });
}

const WARN = /automatsku ponudu/;

describe('AddVenueDialog — auto-publish warning', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  it('warns when the chain default is active AUTO', async () => {
    mockTemplates([chainDefault({ active: true, publishMode: 'AUTO' })]);
    renderWithProviders(
      <AddVenueDialog firstVenueId={VENUE_ID} onClose={vi.fn()} onDone={vi.fn()} />,
    );
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByText(WARN)).toBeInTheDocument());
  });

  it('does NOT warn when the chain default is MANUAL', async () => {
    mockTemplates([chainDefault({ active: true, publishMode: 'MANUAL' })]);
    renderWithProviders(
      <AddVenueDialog firstVenueId={VENUE_ID} onClose={vi.fn()} onDone={vi.fn()} />,
    );
    const dialog = await screen.findByRole('dialog');
    // Give the query a tick to resolve, then assert the note is absent.
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    expect(within(dialog).queryByText(WARN)).not.toBeInTheDocument();
  });

  it('does NOT warn when the chain default is inactive', async () => {
    mockTemplates([chainDefault({ active: false, publishMode: 'AUTO' })]);
    renderWithProviders(
      <AddVenueDialog firstVenueId={VENUE_ID} onClose={vi.fn()} onDone={vi.fn()} />,
    );
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    expect(within(dialog).queryByText(WARN)).not.toBeInTheDocument();
  });

  it('does NOT warn (and fires no template query) when there is no venue yet', async () => {
    mockTemplates([chainDefault()]);
    renderWithProviders(<AddVenueDialog firstVenueId={null} onClose={vi.fn()} onDone={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText(WARN)).not.toBeInTheDocument();
    // The enabled:false guard means no GET /venues//offer-templates fires.
    expect(apiFetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/offer-templates'),
      expect.anything(),
    );
  });
});

describe('AddVenueDialog — map pin', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    apiFetchMock.mockResolvedValue(undefined);
  });

  it('blocks saving until a pin is placed — no silent Belgrade default', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AddVenueDialog firstVenueId={null} onClose={vi.fn()} onDone={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');

    await user.type(within(dialog).getByLabelText('Naziv'), 'Vračar');
    await user.type(within(dialog).getByLabelText('Adresa'), 'Njegoševa 1');
    await user.click(within(dialog).getByRole('button', { name: 'Dodaj lokal' }));

    expect(
      await within(dialog).findByText('Postavite lokaciju lokala na mapi.'),
    ).toBeInTheDocument();
    expect(apiFetchMock).not.toHaveBeenCalledWith(
      '/venues',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('typing coordinates after a blocked submit clears the error, and the save then fires', async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    const onClose = vi.fn();
    renderWithProviders(<AddVenueDialog firstVenueId={null} onClose={onClose} onDone={onDone} />);
    const dialog = await screen.findByRole('dialog');

    await user.type(within(dialog).getByLabelText('Naziv'), 'Vračar');
    await user.type(within(dialog).getByLabelText('Adresa'), 'Njegoševa 1');
    await user.click(within(dialog).getByRole('button', { name: 'Dodaj lokal' }));
    expect(
      await within(dialog).findByText('Postavite lokaciju lokala na mapi.'),
    ).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Geografska širina'), '44.8');
    await user.type(within(dialog).getByLabelText('Geografska dužina'), '20.46');
    expect(
      within(dialog).queryByText('Postavite lokaciju lokala na mapi.'),
    ).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Dodaj lokal' }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        '/venues',
        expect.objectContaining({
          method: 'POST',
          body: expect.objectContaining({ lat: 44.8, lng: 20.46 }),
        }),
      );
    });
  });
});
