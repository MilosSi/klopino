import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { renderWithProviders } from '../../test/render';
import { ResetPasswordScreen } from './reset-password-screen';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { ApiError, apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const TOKEN_ROUTE = '/reset-password?token=abcdefghijklmnopqrstuvwxyz';

async function fillAndSubmit(password: string, confirm = password) {
  await userEvent.type(screen.getByLabelText('Nova lozinka'), password);
  await userEvent.type(screen.getByLabelText('Potvrdite lozinku'), confirm);
  await userEvent.click(screen.getByRole('button', { name: 'Postavi lozinku' }));
}

describe('ResetPasswordScreen', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    apiFetchMock.mockResolvedValue(undefined as never);
  });

  it('shows the invalid-link state when no token is present in the URL', () => {
    renderWithProviders(<ResetPasswordScreen />, { route: '/reset-password' });

    expect(screen.getByRole('alert')).toHaveTextContent('Link je istekao ili je već iskorišćen.');
    expect(screen.queryByLabelText('Nova lozinka')).not.toBeInTheDocument();
  });

  it('renders the password form when a token is present', () => {
    renderWithProviders(<ResetPasswordScreen />, { route: TOKEN_ROUTE });

    expect(screen.getByLabelText('Nova lozinka')).toBeInTheDocument();
    expect(screen.getByLabelText('Potvrdite lozinku')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Postavi lozinku' })).toBeInTheDocument();
  });

  it('a too-short password says SO — it must never read as an expired link', async () => {
    renderWithProviders(<ResetPasswordScreen />, { route: TOKEN_ROUTE });
    await fillAndSubmit('kratka1');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Lozinka mora imati bar 10 znakova.',
    );
    expect(screen.queryByText('Link je istekao ili je već iskorišćen.')).not.toBeInTheDocument();
    // The token is untouched: nothing was sent.
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('keeps the mismatch alert for two different passwords', async () => {
    renderWithProviders(<ResetPasswordScreen />, { route: TOKEN_ROUTE });
    await fillAndSubmit('dovoljno-duga-1', 'dovoljno-duga-2');

    expect(await screen.findByRole('alert')).toHaveTextContent('Lozinke se ne podudaraju.');
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('submits a valid password and reports success', async () => {
    renderWithProviders(<ResetPasswordScreen />, { route: TOKEN_ROUTE });
    await fillAndSubmit('dovoljno-duga-1');

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledWith('/auth/reset-password', {
        method: 'POST',
        body: { token: 'abcdefghijklmnopqrstuvwxyz', newPassword: 'dovoljno-duga-1' },
      });
    });
    expect(await screen.findByText('Lozinka je promenjena')).toBeInTheDocument();
  });

  it('only a real AUTH_RESET_INVALID from the server reads as an expired link', async () => {
    apiFetchMock.mockRejectedValueOnce(new ApiError('AUTH_RESET_INVALID', 400));
    renderWithProviders(<ResetPasswordScreen />, { route: TOKEN_ROUTE });
    await fillAndSubmit('dovoljno-duga-1');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Link je istekao ili je već iskorišćen.',
    );
  });

  it('any other failure shows a generic error, not the expired-link lie', async () => {
    apiFetchMock.mockRejectedValueOnce(new Error('Failed to fetch'));
    renderWithProviders(<ResetPasswordScreen />, { route: TOKEN_ROUTE });
    await fillAndSubmit('dovoljno-duga-1');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Došlo je do greške. Pokušajte ponovo.',
    );
    expect(screen.queryByText('Link je istekao ili je već iskorišćen.')).not.toBeInTheDocument();
  });
});
