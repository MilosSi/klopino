import { screen } from '@testing-library/react';
import { Outlet, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { formatDate } from '../../../lib/format';
import { renderWithProviders } from '../../../test/render';
import { OverviewPage } from './overview-page';

vi.mock('../../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const CHAIN_ID = '0192f0c0-0000-7000-8000-0000000000c1';

const TRIAL_END = new Date('2099-01-01T00:00:00.000Z');

const venues = [
  { id: '0192f0c0-0000-7000-8000-0000000000a1', name: 'Novi Beograd', trialEndsAt: TRIAL_END },
  { id: '0192f0c0-0000-7000-8000-0000000000a2', name: 'Vračar', trialEndsAt: null },
];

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

beforeEach(() => {
  apiFetchMock.mockReset();
  // The page renders skeletons while /overview is pending — the Combobox label
  // comes from the outlet context, not the API response, so this never resolving.
  apiFetchMock.mockImplementation(() => new Promise(() => {}));
});

function renderOverview(route: string, contextVenues: typeof venues = venues) {
  return renderWithProviders(
    <Routes>
      <Route
        element={
          <Outlet context={{ venues: contextVenues, activeVenueId: contextVenues[0]?.id, me }} />
        }
      >
        <Route path="/venue" element={<OverviewPage />} />
      </Route>
    </Routes>,
    { route },
  );
}

/** Deep link from Performanse: /venue?venueId=… preselects the Pregled venue filter. */
describe('OverviewPage — venueId deep link', () => {
  it('preselects the venue named by ?venueId= in the combobox', async () => {
    renderOverview(`/venue?venueId=${venues[1].id}`);
    expect(await screen.findByRole('combobox', { name: 'Izbor lokala' })).toHaveTextContent(
      'Vračar',
    );
  });

  it('an unknown venueId falls back to „Svi lokali"', async () => {
    renderOverview('/venue?venueId=0192f0c0-0000-7000-8000-00000000ffff');
    expect(await screen.findByRole('combobox', { name: 'Izbor lokala' })).toHaveTextContent(
      'Svi lokali',
    );
  });
});

/** The „Probni period do {datum}" pill in the header subtitle. */
describe('OverviewPage — trial pill', () => {
  const pillText = `Probni period do ${formatDate(TRIAL_END, 'sr')}`;

  it('shows the pill when the FILTERED venue is in trial', async () => {
    renderOverview(`/venue?venueId=${venues[0]?.id ?? ''}`);
    expect(await screen.findByText(pillText)).toBeInTheDocument();
  });

  it('shows the pill for a single-venue context without any filter', async () => {
    renderOverview('/venue', [
      { id: '0192f0c0-0000-7000-8000-0000000000a1', name: 'Novi Beograd', trialEndsAt: TRIAL_END },
    ]);
    expect(await screen.findByText(pillText)).toBeInTheDocument();
  });

  it('hides the pill on the multi-venue „Svi lokali" view and for expired/absent trials', async () => {
    renderOverview('/venue');
    await screen.findByRole('combobox', { name: 'Izbor lokala' });
    expect(screen.queryByText(/Probni period do/)).not.toBeInTheDocument();

    // Filtered venue WITHOUT a trial → no pill.
    renderOverview(`/venue?venueId=${venues[1]?.id ?? ''}`);
    await screen.findAllByRole('combobox', { name: 'Izbor lokala' });
    expect(screen.queryByText(/Probni period do/)).not.toBeInTheDocument();

    // Single venue with an EXPIRED trial → no pill.
    renderOverview('/venue', [
      {
        id: '0192f0c0-0000-7000-8000-0000000000a1',
        name: 'Novi Beograd',
        trialEndsAt: new Date('2020-01-01T00:00:00.000Z'),
      },
    ]);
    await screen.findAllByRole('combobox', { name: 'Izbor lokala' });
    expect(screen.queryByText(/Probni period do/)).not.toBeInTheDocument();
  });
});
