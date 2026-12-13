import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { renderWithProviders } from '../../../test/render';
import { LocationsSection } from './locations-page';

vi.mock('../../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api-client')>();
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
import { apiFetch } from '../../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const CHAIN_ID = '0192f0c0-0000-7000-8000-0000000000c1';
const V1 = '0192f0c0-0000-7000-8000-0000000000a1';
const V2 = '0192f0c0-0000-7000-8000-0000000000a2';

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

import type { VenuePublic } from '@so/contracts';

function venue(id: string, name: string, status: VenuePublic['status'] = 'ACTIVE') {
  return {
    id,
    name,
    type: 'BAKERY' as const,
    address: 'Njegoševa 1, Beograd',
    lat: 44.8,
    lng: 20.47,
    status,
  };
}

let mockDeactivated = false;

function mockLocations() {
  apiFetchMock.mockImplementation((path: string, options?: { method?: string }) => {
    const method = options?.method ?? 'GET';
    const detailMatch = /^\/venues\/([^/]+)$/.exec(path);
    if (detailMatch && method === 'GET') {
      return Promise.resolve({
        ...venue(detailMatch[1] ?? '', 'Vračar'),
        chainId: CHAIN_ID,
        fiscalArticleName: 'Klopino kesa',
        bagDescription: null,
        usesChainDefault: true,
        publishingPaused: false,
        deactivated: mockDeactivated,
        collectedBagsTotal: 42,
      });
    }
    if (detailMatch && method === 'PATCH') {
      return Promise.resolve({ ...venue(detailMatch[1] ?? '', 'Novo ime') });
    }
    return Promise.resolve(undefined);
  });
}

beforeEach(() => {
  apiFetchMock.mockReset();
  mockDeactivated = false;
});

describe('LocationsSection — list', () => {
  it('renders every venue with a translated status pill, never a raw enum', async () => {
    mockLocations();
    renderWithProviders(
      <LocationsSection venues={[venue(V1, 'Vračar'), venue(V2, 'Zemun', 'SUSPENDED')]} me={me} />,
    );

    const v1Row = (await screen.findByText('Vračar')).closest('tr') as HTMLElement;
    expect(within(v1Row).getByText('Aktivan')).toBeInTheDocument();
    const v2Row = screen.getByText('Zemun').closest('tr') as HTMLElement;
    expect(within(v2Row).getByText('Suspendovan')).toBeInTheDocument();
    expect(screen.getAllByText(/Njegoševa 1/).length).toBeGreaterThan(0);
    expect(screen.queryByText('ACTIVE')).not.toBeInTheDocument();
    expect(screen.queryByText('BAKERY')).not.toBeInTheDocument();
    // Total collected bags comes from the per-venue detail read — its own column.
    expect(await within(v1Row).findByText('42')).toBeInTheDocument();
  });

  it('a CHAIN_OWNER gets the add button, a VENUE_OWNER does not', async () => {
    mockLocations();
    const { unmount } = renderWithProviders(
      <LocationsSection venues={[venue(V1, 'Vračar')]} me={me} />,
    );
    expect(await screen.findByRole('button', { name: 'Dodaj lokal' })).toBeInTheDocument();
    unmount();

    mockLocations();
    renderWithProviders(
      <LocationsSection
        venues={[venue(V1, 'Vračar')]}
        me={{ ...me, role: 'VENUE_OWNER' as const }}
      />,
    );
    await screen.findByText('Vračar');
    expect(screen.queryByRole('button', { name: 'Dodaj lokal' })).not.toBeInTheDocument();
  });

  it('shows the empty state when the chain has no venues', () => {
    mockLocations();
    renderWithProviders(<LocationsSection venues={[]} me={me} />);
    expect(screen.getByText('Nema lokala — dodaj prvi.')).toBeInTheDocument();
  });
});

describe('LocationsSection — edit dialog', () => {
  it('prefills from the detail read (incl. fiscal name; no PIB — it is chain-level) and PATCHes the whitelist', async () => {
    const user = userEvent.setup();
    mockLocations();
    renderWithProviders(<LocationsSection venues={[venue(V1, 'Vračar')]} me={me} />);

    await user.click(await screen.findByRole('button', { name: 'Izmeni' }));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByLabelText('Naziv')).toHaveValue('Vračar');
    expect(within(dialog).getByLabelText('Fiskalni naziv artikla')).toHaveValue('Klopino kesa');
    // queryAllByText (not queryByText) — throws on multiple matches, and a
    // broad text scan already subsumes the label-text case.
    expect(within(dialog).queryAllByText(/PIB/)).toHaveLength(0);

    const name = within(dialog).getByLabelText('Naziv');
    await user.clear(name);
    await user.type(name, 'Novo ime');
    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/venues/${V1}`,
        expect.objectContaining({
          method: 'PATCH',
          body: {
            name: 'Novo ime',
            type: 'BAKERY',
            address: 'Njegoševa 1, Beograd',
            lat: 44.8,
            lng: 20.47,
            fiscalArticleName: 'Klopino kesa',
            bagDescription: null,
          },
        }),
      );
    });
  });

  it('shows the map picker and fills coordinates from the browser location', async () => {
    const user = userEvent.setup();
    mockLocations();
    const getCurrentPosition = vi.fn(
      (success: (position: { coords: { latitude: number; longitude: number } }) => void) =>
        success({ coords: { latitude: 44.9123456, longitude: 20.5654321 } }),
    );
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
    renderWithProviders(<LocationsSection venues={[venue(V1, 'Vračar')]} me={me} />);

    await user.click(await screen.findByRole('button', { name: 'Izmeni' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('map')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Upotrebi moju lokaciju' }));
    expect(within(dialog).getByLabelText('Geografska širina')).toHaveValue('44.912346');
    expect(within(dialog).getByLabelText('Geografska dužina')).toHaveValue('20.565432');
    vi.unstubAllGlobals();
  });

  it('rejects a blank name client-side without calling the API', async () => {
    const user = userEvent.setup();
    mockLocations();
    renderWithProviders(<LocationsSection venues={[venue(V1, 'Vračar')]} me={me} />);

    await user.click(await screen.findByRole('button', { name: 'Izmeni' }));
    const dialog = await screen.findByRole('dialog');
    await user.clear(within(dialog).getByLabelText('Naziv'));
    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));

    expect(await within(dialog).findByText('Unesi naziv lokala.')).toBeInTheDocument();
    expect(apiFetchMock).not.toHaveBeenCalledWith(
      `/venues/${V1}`,
      expect.objectContaining({ method: 'PATCH' }),
    );
  });
});

describe('LocationsSection — add venue', () => {
  it('the add dialog has no PIB field (it is chain-level) and shows the map picker', async () => {
    const user = userEvent.setup();
    mockLocations();
    renderWithProviders(<LocationsSection venues={[venue(V1, 'Vračar')]} me={me} />);

    await user.click(await screen.findByRole('button', { name: 'Dodaj lokal' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryAllByText(/PIB/)).toHaveLength(0);
    expect(within(dialog).getByTestId('map')).toBeInTheDocument();
  });
});

describe('LocationsSection — deactivation (the owner switch)', () => {
  it('deactivating asks for an explicit confirm, then PATCHes deactivated', async () => {
    const user = userEvent.setup();
    mockLocations();
    renderWithProviders(<LocationsSection venues={[venue(V1, 'Vračar')]} me={me} />);

    await user.click(await screen.findByRole('button', { name: 'Deaktiviraj' }));
    const dialog = await screen.findByRole('dialog');
    // The billing rule is stated in the confirm, not guessed later.
    expect(within(dialog).getByText(/mesec bez aktivnosti se ne naplaćuje/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Deaktiviraj lokal' }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/venues/${V1}`,
        expect.objectContaining({ method: 'PATCH', body: { deactivated: true } }),
      );
    });
  });

  it('a deactivated venue shows the badge and reactivates with one tap', async () => {
    const user = userEvent.setup();
    mockDeactivated = true;
    mockLocations();
    renderWithProviders(<LocationsSection venues={[venue(V1, 'Vračar')]} me={me} />);

    expect(await screen.findByText('Deaktiviran')).toBeInTheDocument();
    // ONE state at a time: a deactivated venue never also shows "Aktivan".
    expect(screen.queryByText('Aktivan')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Aktiviraj' }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/venues/${V1}`,
        expect.objectContaining({ method: 'PATCH', body: { deactivated: false } }),
      );
    });
  });
});

describe('LocationsSection — a11y', () => {
  it('has no axe violations in the composed state', async () => {
    mockLocations();
    const { container } = renderWithProviders(
      <LocationsSection venues={[venue(V1, 'Vračar')]} me={me} />,
    );
    await screen.findByText('Vračar');
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
