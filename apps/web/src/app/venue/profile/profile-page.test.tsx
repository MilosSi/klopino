import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { renderWithProviders } from '../../../test/render';
import { ProfileSection } from './profile-page';

vi.mock('../../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const me = {
  id: 'u1',
  name: 'Ana',
  email: 'ana@x.test',
  role: 'VENUE_STAFF' as const,
  chainId: 'c1',
  chainName: 'Pekara Primer',
  avatarUrl: null,
  venues: [{ id: 'v1', name: 'Vračar' }],
};

beforeEach(() => {
  apiFetchMock.mockReset();
  apiFetchMock.mockImplementation((path: string, options?: { method?: string }) => {
    const method = options?.method ?? 'GET';
    if (path === '/users/me' && method === 'PATCH') {
      return Promise.resolve({ ...me });
    }
    if (path === '/auth/change-password' && method === 'POST') {
      return Promise.resolve(undefined);
    }
    return Promise.resolve(undefined);
  });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 204 }));
});

describe('ProfileSection', () => {
  it('shows the read-only email, role, chain, and venues', () => {
    renderWithProviders(<ProfileSection me={me} />);

    expect(screen.getByText('ana@x.test')).toBeInTheDocument();
    expect(screen.getByText('Radnik')).toBeInTheDocument();
    expect(screen.getByText('Pekara Primer')).toBeInTheDocument();
    expect(screen.getByText('Vračar')).toBeInTheDocument();
  });

  it('saves the changed name via PATCH /users/me', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ProfileSection me={me} />);

    const name = screen.getByLabelText('Ime');
    await user.clear(name);
    await user.type(name, 'Ana N.');
    await user.click(screen.getByRole('button', { name: 'Sačuvaj' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        '/users/me',
        expect.objectContaining({
          method: 'PATCH',
          body: expect.objectContaining({ name: 'Ana N.' }),
        }),
      );
    });
  });

  it('does NOT PATCH /users/me when nothing changed', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ProfileSection me={me} />);

    await user.click(screen.getByRole('button', { name: 'Sačuvaj' }));

    expect(apiFetchMock).not.toHaveBeenCalledWith('/users/me', expect.anything());
  });

  it('shows „Ceo lanac" for a chain owner with no venues', () => {
    renderWithProviders(
      <ProfileSection
        me={{ ...me, role: 'CHAIN_OWNER', venues: [], chainName: 'Pekara Primer' }}
      />,
    );

    expect(screen.getByText('Ceo lanac')).toBeInTheDocument();
  });

  it('shows a mismatch note and does NOT POST when new/confirm differ', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ProfileSection me={me} />);

    await user.type(screen.getByLabelText('Trenutna lozinka'), 'staraLozinka123');
    await user.type(screen.getByLabelText('Nova lozinka'), 'novaLozinka123');
    await user.type(screen.getByLabelText('Potvrdi novu lozinku'), 'drugacijaLozinka123');
    await user.click(screen.getByRole('button', { name: 'Promeni lozinku' }));

    expect(await screen.findByText('Lozinke se ne podudaraju.')).toBeInTheDocument();
    expect(apiFetchMock).not.toHaveBeenCalledWith('/auth/change-password', expect.anything());
  });

  it('changes the password when new/confirm match', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ProfileSection me={me} />);

    await user.type(screen.getByLabelText('Trenutna lozinka'), 'staraLozinka123');
    await user.type(screen.getByLabelText('Nova lozinka'), 'novaLozinka123');
    await user.type(screen.getByLabelText('Potvrdi novu lozinku'), 'novaLozinka123');
    await user.click(screen.getByRole('button', { name: 'Promeni lozinku' }));

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith(
        '/auth/change-password',
        expect.objectContaining({
          method: 'POST',
          body: { currentPassword: 'staraLozinka123', newPassword: 'novaLozinka123' },
        }),
      );
    });
  });

  it('flashes success and clears the password inputs on change', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ProfileSection me={me} />);

    const current = screen.getByLabelText('Trenutna lozinka');
    const next = screen.getByLabelText('Nova lozinka');
    const confirm = screen.getByLabelText('Potvrdi novu lozinku');
    await user.type(current, 'staraLozinka123');
    await user.type(next, 'novaLozinka123');
    await user.type(confirm, 'novaLozinka123');
    await user.click(screen.getByRole('button', { name: 'Promeni lozinku' }));

    expect(await screen.findByText('Lozinka je promenjena.')).toBeInTheDocument();
    expect(current).toHaveValue('');
    expect(next).toHaveValue('');
    expect(confirm).toHaveValue('');
  });
});
