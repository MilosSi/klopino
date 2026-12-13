import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { renderWithProviders } from '../../../test/render';
import { StaffSection } from './staff-page';

vi.mock('../../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { ApiError, apiFetch } from '../../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const CHAIN_ID = '0192f0c0-0000-7000-8000-0000000000c1';
const VA = '0192f0c0-0000-7000-8000-0000000000a1';
const VB = '0192f0c0-0000-7000-8000-0000000000a2';
const VC = '0192f0c0-0000-7000-8000-0000000000a3';
const VC2 = '0192f0c0-0000-7000-8000-0000000000a4';
const ME_ID = '0192f0c0-0000-7000-8000-0000000000e1';
const WORKER_ID = '0192f0c0-0000-7000-8000-0000000000e2';
const IDLE_ID = '0192f0c0-0000-7000-8000-0000000000e3';

const venue = (id: string, name: string) => ({ id, name });

const VENUE_A = venue(VA, 'Pekara A');
const VENUE_B = venue(VB, 'Pekara B');
const VENUE_C = venue(VC, 'Pekara C');
const VENUE_C2 = venue(VC2, 'Pekara C2');

const chainOwnerMe = {
  id: ME_ID,
  email: 'owner@x.test',
  name: 'Nikola Vlasnik',
  role: 'CHAIN_OWNER' as const,
  chainId: CHAIN_ID,
  chainName: 'Pekara Primer',
  avatarUrl: null,
  venues: [],
};

const venueOwnerMe = {
  ...chainOwnerMe,
  role: 'VENUE_OWNER' as const,
};

/** The A+B+C worker from the agreed model — the partial-authority case. */
const workerItem = {
  id: WORKER_ID,
  name: 'Ana Anić',
  email: 'ana@x.test',
  role: 'VENUE_STAFF' as const,
  venues: [
    { id: VA, name: 'Pekara A' },
    { id: VB, name: 'Pekara B' },
    { id: VC, name: 'Pekara C' },
  ],
  avatarUrl: 'https://storage.local/avatars/ana.png?sig=x',
  manageable: true,
};

const selfItem = {
  id: ME_ID,
  name: 'Nikola Vlasnik',
  email: 'owner@x.test',
  role: 'CHAIN_OWNER' as const,
  venues: [],
  avatarUrl: null,
  manageable: false,
};

const workerElsewhereItem = {
  id: '0192f0c0-0000-7000-8000-0000000000e4',
  name: 'Mika Mikić',
  email: 'mika@x.test',
  role: 'VENUE_STAFF' as const,
  venues: [{ id: VA, name: 'Pekara A' }],
  avatarUrl: null,
  manageable: true,
};

const offboardedItem = {
  id: IDLE_ID,
  name: 'Pera Perić',
  email: 'pera@x.test',
  role: 'VENUE_STAFF' as const,
  venues: [],
  avatarUrl: null,
  manageable: true,
};

function mockStaff(items: unknown[]) {
  apiFetchMock.mockImplementation((path: string, options?: { method?: string }) => {
    const method = options?.method ?? 'GET';
    if (path === '/users' && method === 'GET') return Promise.resolve(items);
    if (/^\/users\/[^/]+\/avatar-upload-url$/.test(path) && method === 'POST') {
      const targetId = path.split('/')[2];
      return Promise.resolve({
        url: 'https://storage.local/post',
        fields: { sig: 'x' },
        key: `avatars/${targetId}/new.png`,
        constraints: {},
      });
    }
    if (path === '/users' && method === 'POST') {
      return Promise.resolve({ id: IDLE_ID, name: 'Nova Osoba' });
    }
    if (/^\/users\/[^/]+$/.test(path) && method === 'PATCH') {
      return Promise.resolve(workerItem);
    }
    if (/^\/users\/[^/]+(\/venues)?$/.test(path) && method === 'DELETE') {
      return Promise.resolve(undefined);
    }
    return Promise.resolve(undefined);
  });
}

const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement;

beforeEach(() => {
  apiFetchMock.mockReset();
});

describe('StaffSection — table', () => {
  it('renders one shared table: role pills, venues, self marker, icon actions — never a raw enum', async () => {
    mockStaff([selfItem, workerItem, offboardedItem]);
    renderWithProviders(
      <StaffSection venues={[VENUE_A, VENUE_B, VENUE_C, VENUE_C2]} me={chainOwnerMe} />,
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();

    const workerRow = await rowOf('Ana Anić');
    expect(within(workerRow).getByText('Radnik')).toBeInTheDocument();
    expect(within(workerRow).getByText(/Pekara A/)).toBeInTheDocument();
    // Actions are ICONS with accessible names, not text buttons.
    expect(within(workerRow).getByRole('button', { name: 'Izmeni' })).toBeInTheDocument();
    expect(within(workerRow).getByRole('button', { name: 'Ukloni pristup' })).toBeInTheDocument();

    // Self: marked, role shown; own profile IS editable (name/photo), but
    // never offboardable/deletable.
    const selfRow = await rowOf('Nikola Vlasnik');
    expect(within(selfRow).getByText('(vi)')).toBeInTheDocument();
    expect(within(selfRow).getByText('Vlasnik lanca')).toBeInTheDocument();
    expect(within(selfRow).getByText('Ceo lanac')).toBeInTheDocument();
    expect(within(selfRow).getByRole('button', { name: 'Izmeni' })).toBeInTheDocument();
    expect(
      within(selfRow).queryByRole('button', { name: 'Ukloni pristup' }),
    ).not.toBeInTheDocument();
    expect(within(selfRow).queryByRole('button', { name: 'Obriši nalog' })).not.toBeInTheDocument();

    // Offboarded: "no venues" pill, re-assignable via edit, nothing to remove.
    const idleRow = await rowOf('Pera Perić');
    expect(within(idleRow).getByText('Bez lokala')).toBeInTheDocument();
    expect(within(idleRow).getByRole('button', { name: 'Izmeni' })).toBeInTheDocument();
    expect(
      within(idleRow).queryByRole('button', { name: 'Ukloni pristup' }),
    ).not.toBeInTheDocument();

    expect(screen.queryByText('VENUE_STAFF')).not.toBeInTheDocument();
    expect(screen.queryByText('CHAIN_OWNER')).not.toBeInTheDocument();
  });

  it('explains the visibility/authority system in one quiet note', async () => {
    mockStaff([selfItem]);
    renderWithProviders(<StaffSection venues={[VENUE_C]} me={venueOwnerMe} />);
    expect(
      await screen.findByText(/Dodele menjaš samo za lokale kojima upravljaš/),
    ).toBeInTheDocument();
  });

  it('shows the empty state when nothing is in scope', async () => {
    mockStaff([]);
    renderWithProviders(<StaffSection venues={[VENUE_C]} me={venueOwnerMe} />);
    expect(await screen.findByText('Još nema zaposlenih.')).toBeInTheDocument();
  });

  it('add-staff picks venues through the SAME searchable multi-select as edit', async () => {
    const user = userEvent.setup();
    mockStaff([selfItem]);
    renderWithProviders(
      <StaffSection venues={[VENUE_A, VENUE_B, VENUE_C, VENUE_C2]} me={chainOwnerMe} />,
    );

    await user.click(await screen.findByRole('button', { name: 'Dodaj osoblje' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Novo osoblje')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Ime i prezime'), 'Sara Sarić');
    await user.type(within(dialog).getByLabelText('Email'), 'sara@x.test');
    await user.type(within(dialog).getByLabelText('Početna lozinka'), 'klopino-pass-1');

    // No checkbox soup — the venue picker is the multi-select combobox.
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    const picker = within(dialog).getByRole('combobox', { name: 'Lokali' });
    await user.click(picker);
    const listbox = await screen.findByRole('listbox');
    await user.click(within(listbox).getByText('Pekara A'));
    await user.click(within(listbox).getByText('Pekara C'));
    await user.keyboard('{Escape}');

    await user.click(within(dialog).getByRole('button', { name: 'Dodaj osoblje' }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        '/users',
        expect.objectContaining({
          method: 'POST',
          body: {
            name: 'Sara Sarić',
            email: 'sara@x.test',
            password: 'klopino-pass-1',
            role: 'VENUE_STAFF',
            venueIds: [VA, VC],
          },
        }),
      );
    });
  });
});

describe('StaffSection — filters', () => {
  it('search narrows by name/email; a no-match state names the problem', async () => {
    const user = userEvent.setup();
    mockStaff([selfItem, workerItem, offboardedItem]);
    renderWithProviders(
      <StaffSection venues={[VENUE_A, VENUE_B, VENUE_C, VENUE_C2]} me={chainOwnerMe} />,
    );
    await screen.findByRole('table');

    await user.type(screen.getByRole('searchbox'), 'ana@');
    expect(screen.getByText('Ana Anić')).toBeInTheDocument();
    expect(screen.queryByText('Pera Perić')).not.toBeInTheDocument();

    await user.clear(screen.getByRole('searchbox'));
    await user.type(screen.getByRole('searchbox'), 'ne-postoji');
    expect(screen.getByText('Nema rezultata za zadate filtere.')).toBeInTheDocument();
  });

  it('venue filter keeps only accounts assigned to that venue', async () => {
    const user = userEvent.setup();
    mockStaff([selfItem, workerItem, offboardedItem]);
    renderWithProviders(
      <StaffSection venues={[VENUE_A, VENUE_B, VENUE_C, VENUE_C2]} me={chainOwnerMe} />,
    );
    await screen.findByRole('table');

    await user.click(screen.getByRole('combobox', { name: 'Filter po lokalu' }));
    await user.click(await screen.findByText('Pekara C'));
    expect(screen.getByText('Ana Anić')).toBeInTheDocument();
    expect(screen.queryByText('Pera Perić')).not.toBeInTheDocument();
    expect(screen.queryByText('Nikola Vlasnik')).not.toBeInTheDocument();
  });
});

describe('StaffSection — edit dialog', () => {
  it('edits name and venues via multi-select; sends only what changed', async () => {
    const user = userEvent.setup();
    mockStaff([workerItem]);
    renderWithProviders(<StaffSection venues={[VENUE_C, VENUE_C2]} me={venueOwnerMe} />);

    const workerRow = await rowOf('Ana Anić');
    await user.click(within(workerRow).getByRole('button', { name: 'Izmeni' }));
    const dialog = await screen.findByRole('dialog');

    // Name prefilled; venue picker shows only MY venues, current ones selected.
    expect(within(dialog).getByLabelText('Ime i prezime')).toHaveValue('Ana Anić');
    const picker = within(dialog).getByRole('combobox', { name: 'Lokali' });
    expect(picker).toHaveTextContent('Pekara C');
    // A and B are outside this owner's authority — noted, never editable.
    expect(within(dialog).getByText(/Radi i u: Pekara A, Pekara B/)).toBeInTheDocument();

    // Swap C for C2 in the multi-select (options render in a portal).
    await user.click(picker);
    await user.click(await screen.findByText('Pekara C2'));
    const listbox = screen.getByRole('listbox');
    await user.click(within(listbox).getByText('Pekara C'));
    await user.keyboard('{Escape}');
    // Nested layers: Esc closed the picker, the dialog survives.
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/users/${WORKER_ID}`,
        expect.objectContaining({ method: 'PATCH', body: { venueIds: [VC2] } }),
      );
    });
  });

  it('a pure rename sends only the name', async () => {
    const user = userEvent.setup();
    mockStaff([workerItem]);
    renderWithProviders(<StaffSection venues={[VENUE_C, VENUE_C2]} me={venueOwnerMe} />);

    const workerRow = await rowOf('Ana Anić');
    await user.click(within(workerRow).getByRole('button', { name: 'Izmeni' }));
    const dialog = await screen.findByRole('dialog');

    const name = within(dialog).getByLabelText('Ime i prezime');
    await user.clear(name);
    await user.type(name, 'Ana Marić');
    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/users/${WORKER_ID}`,
        expect.objectContaining({ method: 'PATCH', body: { name: 'Ana Marić' } }),
      );
    });
  });

  it('an empty venue selection cannot be saved — full removal is the offboard action', async () => {
    const user = userEvent.setup();
    mockStaff([workerItem]);
    renderWithProviders(<StaffSection venues={[VENUE_C, VENUE_C2]} me={venueOwnerMe} />);

    const workerRow = await rowOf('Ana Anić');
    await user.click(within(workerRow).getByRole('button', { name: 'Izmeni' }));
    const dialog = await screen.findByRole('dialog');

    const picker = within(dialog).getByRole('combobox', { name: 'Lokali' });
    await user.click(picker);
    const listbox = await screen.findByRole('listbox');
    await user.click(within(listbox).getByText('Pekara C'));
    await user.keyboard('{Escape}');

    expect(within(dialog).getByRole('button', { name: 'Sačuvaj' })).toBeDisabled();
    expect(within(dialog).getByText(/Ukloni pristup/)).toBeInTheDocument();
    expect(apiFetchMock).not.toHaveBeenCalledWith(
      `/users/${WORKER_ID}`,
      expect.objectContaining({ method: 'PATCH' }),
    );
  });
});

describe('StaffSection — self profile (name + photo, never assignments)', () => {
  it('editing yourself hides the venue picker and PATCHes only the name', async () => {
    const user = userEvent.setup();
    mockStaff([selfItem]);
    renderWithProviders(
      <StaffSection venues={[VENUE_A, VENUE_B, VENUE_C, VENUE_C2]} me={chainOwnerMe} />,
    );

    const selfRow = await rowOf('Nikola Vlasnik');
    await user.click(within(selfRow).getByRole('button', { name: 'Izmeni' }));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).queryByRole('combobox', { name: 'Lokali' })).not.toBeInTheDocument();

    const name = within(dialog).getByLabelText('Ime i prezime');
    await user.clear(name);
    await user.type(name, 'Nikola Novi');
    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/users/${ME_ID}`,
        expect.objectContaining({ method: 'PATCH', body: { name: 'Nikola Novi' } }),
      );
    });
  });

  it('a venue-level self edit explains WHY assignments are missing', async () => {
    const user = userEvent.setup();
    const venueOwnerSelf = {
      id: ME_ID,
      name: 'Nikola Vlasnik',
      email: 'owner@x.test',
      role: 'VENUE_OWNER' as const,
      venues: [{ id: VC, name: 'Pekara C' }],
      avatarUrl: null,

      manageable: false,
    };
    mockStaff([venueOwnerSelf]);
    renderWithProviders(<StaffSection venues={[VENUE_C, VENUE_C2]} me={venueOwnerMe} />);

    const selfRow = await rowOf('Nikola Vlasnik');
    await user.click(within(selfRow).getByRole('button', { name: 'Izmeni' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('combobox', { name: 'Lokali' })).not.toBeInTheDocument();
    expect(
      within(dialog).getByText(/Sopstvene dodele lokala ne možeš sam da menjaš/),
    ).toBeInTheDocument();
  });
});

describe('StaffSection — offboard & account removal (two outcomes)', () => {
  it('offboard-only: names kept foreign venues; account removal is DISABLED beyond authority', async () => {
    const user = userEvent.setup();
    mockStaff([workerItem]);
    renderWithProviders(<StaffSection venues={[VENUE_C, VENUE_C2]} me={venueOwnerMe} />);

    const workerRow = await rowOf('Ana Anić');
    await user.click(within(workerRow).getByRole('button', { name: 'Ukloni pristup' }));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByText(/Pekara C/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Ostaju dodele u: Pekara A, Pekara B/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Nalog ostaje/)).toBeInTheDocument();

    // A+B are not this owner's — the account can only lose access, not vanish.
    expect(within(dialog).getByRole('button', { name: 'Ukloni i obriši nalog' })).toBeDisabled();
    expect(within(dialog).getByText(/vlasnik lanca/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Samo ukloni pristup' }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/users/${WORKER_ID}/venues`,
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  it('full authority: "Ukloni i obriši nalog" DELETEs the account (email freed)', async () => {
    const user = userEvent.setup();
    const workerCOnly = {
      ...workerItem,
      venues: [{ id: VC, name: 'Pekara C' }],
    };
    mockStaff([workerCOnly]);
    renderWithProviders(<StaffSection venues={[VENUE_C, VENUE_C2]} me={venueOwnerMe} />);

    const workerRow = await rowOf('Ana Anić');
    await user.click(within(workerRow).getByRole('button', { name: 'Ukloni pristup' }));
    const dialog = await screen.findByRole('dialog');

    const remove = within(dialog).getByRole('button', { name: 'Ukloni i obriši nalog' });
    expect(remove).toBeEnabled();
    await user.click(remove);
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/users/${WORKER_ID}`,
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  it('a worker employed only elsewhere: edit available (rotation), no offboard icon', async () => {
    mockStaff([workerElsewhereItem]);
    renderWithProviders(<StaffSection venues={[VENUE_C, VENUE_C2]} me={venueOwnerMe} />);

    const row = await rowOf('Mika Mikić');
    expect(within(row).getByRole('button', { name: 'Izmeni' })).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Ukloni pristup' })).not.toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Obriši nalog' })).not.toBeInTheDocument();
  });

  it('a benched account ("Bez lokala"): CHAIN_OWNER gets the delete icon, VENUE_OWNER does not', async () => {
    const user = userEvent.setup();
    mockStaff([offboardedItem]);
    const { unmount } = renderWithProviders(
      <StaffSection venues={[VENUE_A, VENUE_B, VENUE_C, VENUE_C2]} me={chainOwnerMe} />,
    );

    const idleRow = await rowOf('Pera Perić');
    await user.click(within(idleRow).getByRole('button', { name: 'Obriši nalog' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/email postaje slobodan/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Obriši nalog' }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/users/${IDLE_ID}`,
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
    unmount();

    mockStaff([offboardedItem]);
    renderWithProviders(<StaffSection venues={[VENUE_C, VENUE_C2]} me={venueOwnerMe} />);
    const row = await rowOf('Pera Perić');
    expect(within(row).queryByRole('button', { name: 'Obriši nalog' })).not.toBeInTheDocument();
  });
});

describe('StaffSection — avatars (one form, no separate action)', () => {
  const pickFile = () => new File(['x'], 'slika.png', { type: 'image/png' });

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 204 }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('the table shows the photo when present, initials otherwise', async () => {
    mockStaff([workerItem, offboardedItem]);
    renderWithProviders(<StaffSection venues={[VENUE_C, VENUE_C2]} me={venueOwnerMe} />);

    const withPhoto = await rowOf('Ana Anić');
    expect(withPhoto.querySelector('img')?.getAttribute('src')).toContain('avatars/ana.png');
    const withoutPhoto = await rowOf('Pera Perić');
    expect(withoutPhoto.querySelector('img')).toBeNull();
    expect(within(withoutPhoto).getByText('PP')).toBeInTheDocument();
  });

  it('edit: picking a file uploads INSIDE the form submit and PATCHes the verified key', async () => {
    const user = userEvent.setup();
    mockStaff([workerItem]);
    renderWithProviders(<StaffSection venues={[VENUE_C, VENUE_C2]} me={venueOwnerMe} />);

    const workerRow = await rowOf('Ana Anić');
    await user.click(within(workerRow).getByRole('button', { name: 'Izmeni' }));
    const dialog = await screen.findByRole('dialog');

    // The format note is stated where the choice happens.
    expect(within(dialog).getByText(/JPG, PNG ili WebP/)).toBeInTheDocument();
    expect(within(dialog).getByText(/200×200/)).toBeInTheDocument();
    expect(within(dialog).getByText(/automatski umanjuju/)).toBeInTheDocument();

    await user.upload(within(dialog).getByLabelText(/Profilna slika/), pickFile());
    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/users/${WORKER_ID}/avatar-upload-url`,
        expect.objectContaining({ method: 'POST' }),
      );
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/users/${WORKER_ID}`,
        expect.objectContaining({
          method: 'PATCH',
          body: { avatarKey: `avatars/${WORKER_ID}/new.png` },
        }),
      );
    });
  });

  it('a storage validation failure reads as ITS message, never the generic one', async () => {
    const user = userEvent.setup();
    mockStaff([workerItem]);
    apiFetchMock.mockImplementation((path: string, options?: { method?: string }) => {
      const method = options?.method ?? 'GET';
      if (path === '/users' && method === 'GET') return Promise.resolve([workerItem]);
      if (/^\/users\/[^/]+\/avatar-upload-url$/.test(path) && method === 'POST') {
        return Promise.resolve({
          url: 'https://storage.local/post',
          fields: {},
          key: `avatars/${WORKER_ID}/new.png`,
          constraints: {},
        });
      }
      if (/^\/users\/[^/]+$/.test(path) && method === 'PATCH') {
        return Promise.reject(new ApiError('STORAGE_DIMENSIONS_INVALID', 422));
      }
      return Promise.resolve(undefined);
    });
    renderWithProviders(<StaffSection venues={[VENUE_C, VENUE_C2]} me={venueOwnerMe} />);

    const workerRow = await rowOf('Ana Anić');
    await user.click(within(workerRow).getByRole('button', { name: 'Izmeni' }));
    const dialog = await screen.findByRole('dialog');
    await user.upload(within(dialog).getByLabelText(/Profilna slika/), pickFile());
    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));

    expect(
      await within(dialog).findByText('Slika mora imati najmanje 200×200 piksela.'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/Došlo je do greške/)).not.toBeInTheDocument();
  });

  it('edit: removing the photo PATCHes avatarKey null', async () => {
    const user = userEvent.setup();
    mockStaff([workerItem]);
    renderWithProviders(<StaffSection venues={[VENUE_C, VENUE_C2]} me={venueOwnerMe} />);

    const workerRow = await rowOf('Ana Anić');
    await user.click(within(workerRow).getByRole('button', { name: 'Izmeni' }));
    const dialog = await screen.findByRole('dialog');

    await user.click(within(dialog).getByRole('button', { name: 'Ukloni sliku' }));
    await user.click(within(dialog).getByRole('button', { name: 'Sačuvaj' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/users/${WORKER_ID}`,
        expect.objectContaining({ method: 'PATCH', body: { avatarKey: null } }),
      );
    });
  });

  it('add: the photo is a field of the SAME form — create, then upload + attach', async () => {
    const user = userEvent.setup();
    mockStaff([selfItem]);
    renderWithProviders(<StaffSection venues={[VENUE_A]} me={chainOwnerMe} />);

    await user.click(await screen.findByRole('button', { name: 'Dodaj osoblje' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/JPG, PNG ili WebP/)).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Ime i prezime'), 'Nova Osoba');
    await user.type(within(dialog).getByLabelText('Email'), 'nova@x.test');
    await user.type(within(dialog).getByLabelText('Početna lozinka'), 'klopino-pass-1');
    await user.upload(within(dialog).getByLabelText(/Profilna slika/), pickFile());
    const picker = within(dialog).getByRole('combobox', { name: 'Lokali' });
    await user.click(picker);
    await user.click(within(await screen.findByRole('listbox')).getByText('Pekara A'));
    await user.keyboard('{Escape}');

    await user.click(within(dialog).getByRole('button', { name: 'Dodaj osoblje' }));
    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        '/users',
        expect.objectContaining({ method: 'POST' }),
      );
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/users/${IDLE_ID}/avatar-upload-url`,
        expect.objectContaining({ method: 'POST' }),
      );
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/users/${IDLE_ID}`,
        expect.objectContaining({
          method: 'PATCH',
          body: { avatarKey: `avatars/${IDLE_ID}/new.png` },
        }),
      );
    });
  });
});

describe('StaffSection — a11y', () => {
  it('has no axe violations in the composed state', async () => {
    mockStaff([selfItem, workerItem, offboardedItem]);
    const { container } = renderWithProviders(
      <StaffSection venues={[VENUE_A, VENUE_B, VENUE_C, VENUE_C2]} me={chainOwnerMe} />,
    );
    await screen.findByText('Ana Anić');
    expect(await axe(container)).toHaveNoViolations();
  });
});
