import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { renderWithProviders } from '../../test/render';
import { AdminStaffPage } from './staff-page';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { ApiError, apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const SELF = '0192f0c0-0000-7000-8000-0000000000a1';
const OTHER = '0192f0c0-0000-7000-8000-0000000000a2';
const PENDING = '0192f0c0-0000-7000-8000-0000000000a3';

const ITEMS = [
  {
    id: SELF,
    name: 'Milica Jović',
    email: 'milica.jovic@klopino.example',
    createdAt: '2026-01-04T10:00:00.000Z',
    invitePending: false,
    isSelf: true,
  },
  {
    id: OTHER,
    name: 'Marko Kovač',
    email: 'marko.kovac@klopino.example',
    createdAt: '2026-03-02T10:00:00.000Z',
    invitePending: false,
    isSelf: false,
  },
  {
    id: PENDING,
    name: 'Sofija Ristić',
    email: 'sofija.ristic@klopino.example',
    createdAt: '2026-07-26T10:00:00.000Z',
    invitePending: true,
    isSelf: false,
  },
];

type Overrides = {
  list?: Record<string, unknown>;
  mutationError?: ApiError;
};

function mockApi(overrides: Overrides = {}) {
  const list = {
    items: ITEMS,
    total: ITEMS.length,
    inviteCounts: { active: 2, pending: 1 },
    page: 1,
    pageSize: 12,
    ...overrides.list,
  };
  apiFetchMock.mockImplementation(((path: string, options?: { method?: string }) => {
    if (options?.method !== undefined && options.method !== 'GET') {
      if (overrides.mutationError) return Promise.reject(overrides.mutationError);
      return Promise.resolve(undefined as never);
    }
    const url = new URL(`http://test.local${path}`);
    if (url.pathname === '/admin/staff') return Promise.resolve(list as never);
    return Promise.reject(new Error(`unexpected ${path}`));
  }) as never);
}

function renderPage(route = '/admin/staff') {
  return renderWithProviders(
    <Routes>
      <Route path="/admin/staff" element={<AdminStaffPage />} />
    </Routes>,
    { route },
  );
}

/** The table row containing `name` (scoped queries per row state). */
function rowOf(name: string) {
  const cell = screen.getByText(name);
  const row = cell.closest('tr');
  if (!row) throw new Error(`no row for ${name}`);
  return within(row);
}

describe('AdminStaffPage — staff', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi();
  });

  it('renders the heading with the account + pending-invite subtitle (sr plurals)', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Zaposleni' })).toBeInTheDocument();
    expect(await screen.findByText('3 naloga · 1 pozivnica na čekanju')).toBeInTheDocument();
  });

  it('omits the invite part of the subtitle when nothing is pending', async () => {
    mockApi({
      list: {
        items: ITEMS.slice(0, 2),
        total: 2,
        inviteCounts: { active: 2, pending: 0 },
      },
    });
    renderPage();
    expect(await screen.findByText('2 naloga')).toBeInTheDocument();
    expect(screen.queryByText(/na čekanju/)).not.toBeInTheDocument();
  });

  it('fetches one server-side page with the default params (name asc, page 1)', async () => {
    renderPage();
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        '/admin/staff?sort=name&desc=false&page=1&pageSize=12',
      ),
    );
  });

  it('invite pills carry the q-scoped counts and filter server-side with a page reset', async () => {
    renderPage('/admin/staff?page=2');
    await screen.findByText('Milica Jović');
    expect(screen.getByRole('button', { name: /Svi/ })).toHaveTextContent('3');
    expect(screen.getByRole('button', { name: /Aktivni/ })).toHaveTextContent('2');
    expect(screen.getByRole('button', { name: /Pozivnice/ })).toHaveTextContent('1');

    await userEvent.click(screen.getByRole('button', { name: /Pozivnice/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('invite=pending')),
    );
    const pendingCall = apiFetchMock.mock.calls.findLast(([path]) =>
      String(path).includes('invite=pending'),
    );
    expect(String(pendingCall?.[0])).toContain('page=1');

    await userEvent.click(screen.getByRole('button', { name: /Aktivni/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('invite=active')),
    );
  });

  it('debounces the search into the q param (min 3 chars) and resets the page', async () => {
    renderPage('/admin/staff?page=3');
    await screen.findByText('Milica Jović');
    const input = screen.getByPlaceholderText('Pretraži ime ili e-poštu');
    await userEvent.type(input, 'sofija');
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('q=sofija')),
    );
    const call = apiFetchMock.mock.calls.findLast(([path]) => String(path).includes('q=sofija'));
    expect(String(call?.[0])).toContain('page=1');
  });

  it('a 1–2 char query never leaves the client (empty q stays a valid browse)', async () => {
    renderPage();
    await screen.findByText('Milica Jović');
    await userEvent.type(screen.getByPlaceholderText('Pretraži ime ili e-poštu'), 'so');
    // Give the 300ms debounce a chance to (wrongly) fire.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(apiFetchMock).not.toHaveBeenCalledWith(expect.stringContaining('q=so'));
  });

  it('sorts server-side through the Ime and Dodat headers (asc first, desc on repeat)', async () => {
    renderPage();
    await screen.findByText('Milica Jović');
    await userEvent.click(screen.getByRole('button', { name: /Dodat/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        expect.stringContaining('sort=createdAt&desc=false'),
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: /Dodat/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        expect.stringContaining('sort=createdAt&desc=true'),
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: /Ime/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('sort=name&desc=false')),
    );
  });

  it('server pagination: numbered footer with the range label; next page updates the URL', async () => {
    mockApi({ list: { total: 30, inviteCounts: { active: 27, pending: 3 } } });
    renderPage();
    expect(await screen.findByText('1–12 od 30')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sledeća strana' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('page=2')),
    );
  });

  it('zero filtered rows render the filtered empty state', async () => {
    mockApi({
      list: { items: [], total: 0, inviteCounts: { active: 0, pending: 0 } },
    });
    renderPage('/admin/staff?q=xyz');
    expect(await screen.findByText('Nema naloga za zadate filtere.')).toBeInTheDocument();
  });

  it('renders the table rows: self gets the „ti" chip and NO actions, active others get offboard only', async () => {
    renderPage();
    await screen.findByText('Milica Jović');

    const self = rowOf('Milica Jović');
    expect(self.getByText('ti')).toBeInTheDocument();
    expect(self.getByText('—')).toBeInTheDocument();
    expect(self.queryByRole('button', { name: 'Ukloni nalog' })).not.toBeInTheDocument();
    expect(
      self.queryByRole('button', { name: 'Pošalji pozivnicu ponovo' }),
    ).not.toBeInTheDocument();

    const other = rowOf('Marko Kovač');
    expect(other.getByText('marko.kovac@klopino.example')).toBeInTheDocument();
    expect(other.queryByText('ti')).not.toBeInTheDocument();
    expect(other.getByRole('button', { name: 'Ukloni nalog' })).toBeInTheDocument();
    expect(
      other.queryByRole('button', { name: 'Pošalji pozivnicu ponovo' }),
    ).not.toBeInTheDocument();
  });

  it('renders the pending row with the „pozivnica poslata" chip, resend AND offboard actions', async () => {
    renderPage();
    await screen.findByText('Sofija Ristić');
    const pending = rowOf('Sofija Ristić');
    expect(pending.getByText('pozivnica poslata')).toBeInTheDocument();
    expect(pending.getByRole('button', { name: 'Pošalji pozivnicu ponovo' })).toBeInTheDocument();
    expect(pending.getByRole('button', { name: 'Ukloni nalog' })).toBeInTheDocument();
  });

  it('resend fires POST /admin/staff/:id/resend-invite', async () => {
    renderPage();
    await screen.findByText('Sofija Ristić');
    await userEvent.click(
      rowOf('Sofija Ristić').getByRole('button', { name: 'Pošalji pozivnicu ponovo' }),
    );
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/staff/${PENDING}/resend-invite`, {
        method: 'POST',
        body: {},
      }),
    );
  });

  it('add-admin card: validation blocks an empty submit (no POST)', async () => {
    renderPage();
    await screen.findByText('Milica Jović');
    await userEvent.click(screen.getByRole('button', { name: 'Pošalji pozivnicu' }));
    expect(await screen.findByText('Unesi ime i ispravnu e-poštu.')).toBeInTheDocument();
    expect(apiFetchMock).not.toHaveBeenCalledWith(
      '/admin/staff',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('add-admin card: a valid submit POSTs {name, email} and clears the form', async () => {
    renderPage();
    await screen.findByText('Milica Jović');
    await userEvent.type(screen.getByLabelText('Ime i prezime'), 'Novi Admin');
    await userEvent.type(screen.getByLabelText('E-pošta'), 'novi.admin@klopino.example');
    await userEvent.click(screen.getByRole('button', { name: 'Pošalji pozivnicu' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith('/admin/staff', {
        method: 'POST',
        body: { name: 'Novi Admin', email: 'novi.admin@klopino.example' },
      }),
    );
    await waitFor(() => expect(screen.getByLabelText('Ime i prezime')).toHaveValue(''));
    expect(screen.getByLabelText('E-pošta')).toHaveValue('');
  });

  it('add-admin card: 409 EMAIL_TAKEN renders the inline error', async () => {
    mockApi({ mutationError: new ApiError('ONBOARDING_EMAIL_TAKEN', 409) });
    renderPage();
    await screen.findByText('Milica Jović');
    await userEvent.type(screen.getByLabelText('Ime i prezime'), 'Dupli Nalog');
    await userEvent.type(screen.getByLabelText('E-pošta'), 'milica.jovic@klopino.example');
    await userEvent.click(screen.getByRole('button', { name: 'Pošalji pozivnicu' }));
    expect(await screen.findByText('Nalog sa ovom e-poštom već postoji.')).toBeInTheDocument();
  });

  it('offboard opens the danger modal (name · email + consequences) and confirm fires DELETE', async () => {
    renderPage();
    await screen.findByText('Marko Kovač');
    await userEvent.click(rowOf('Marko Kovač').getByRole('button', { name: 'Ukloni nalog' }));

    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('heading', { name: 'Ukloni admin nalog?' })).toBeInTheDocument();
    expect(dialog.getByText('Marko Kovač · marko.kovac@klopino.example')).toBeInTheDocument();
    expect(dialog.getByText('Nalog se uklanja i prijava više nije moguća.')).toBeInTheDocument();
    expect(dialog.getByText('Radnja se beleži uz tvoje ime.')).toBeInTheDocument();

    await userEvent.click(dialog.getByRole('button', { name: 'Ukloni nalog' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/staff/${OTHER}`, { method: 'DELETE' }),
    );
  });

  it('cancel closes the modal without a DELETE', async () => {
    renderPage();
    await screen.findByText('Marko Kovač');
    await userEvent.click(rowOf('Marko Kovač').getByRole('button', { name: 'Ukloni nalog' }));
    await userEvent.click(screen.getByRole('button', { name: 'Otkaži' }));
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Ukloni admin nalog?' }),
      ).not.toBeInTheDocument(),
    );
    expect(apiFetchMock).not.toHaveBeenCalledWith(
      `/admin/staff/${OTHER}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});
