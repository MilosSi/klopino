import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { renderWithProviders } from '../../test/render';
import { LoginScreen } from './login-screen';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

describe('LoginScreen', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    apiFetchMock.mockResolvedValue(undefined);
    localStorage.clear();
  });

  it('renders the login form with labeled email + password fields', () => {
    renderWithProviders(<LoginScreen />, { route: '/login' });

    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Lozinka')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prijava' })).toBeInTheDocument();
  });

  it('submits with the checkbox default checked: rememberMe: true in the /auth/login body', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LoginScreen />, { route: '/login' });

    await user.type(screen.getByLabelText('Email'), 'vlasnik@lokal.test');
    await user.type(screen.getByLabelText('Lozinka'), 'lozinka123');
    await user.click(screen.getByRole('button', { name: 'Prijava' }));

    expect(apiFetchMock).toHaveBeenCalledWith(
      '/auth/login',
      expect.objectContaining({
        method: 'POST',
        body: { email: 'vlasnik@lokal.test', password: 'lozinka123', rememberMe: true },
      }),
    );
  });

  it('unchecking „Zapamti me" sends rememberMe: false', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LoginScreen />, { route: '/login' });

    await user.type(screen.getByLabelText('Email'), 'vlasnik@lokal.test');
    await user.type(screen.getByLabelText('Lozinka'), 'lozinka123');
    await user.click(screen.getByRole('button', { name: 'Zapamti me na ovom uređaju' }));
    await user.click(screen.getByRole('button', { name: 'Prijava' }));

    expect(apiFetchMock).toHaveBeenCalledWith(
      '/auth/login',
      expect.objectContaining({
        method: 'POST',
        body: { email: 'vlasnik@lokal.test', password: 'lozinka123', rememberMe: false },
      }),
    );
  });

  it('exposes a forgot-password affordance that switches to the forgot view in place', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LoginScreen />, { route: '/login' });

    // The login screen switches views in place (no navigation), so this is a button.
    const forgot = screen.getByRole('button', { name: 'Zaboravili ste lozinku?' });
    await user.click(forgot);

    expect(screen.getByRole('heading', { name: 'Zaboravili ste lozinku?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pošalji link' })).toBeInTheDocument();
  });

  it('opens directly on the forgot view when initialView is forgot', () => {
    renderWithProviders(<LoginScreen initialView="forgot" />, {
      route: '/forgot-password',
    });

    expect(screen.getByRole('heading', { name: 'Zaboravili ste lozinku?' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pošalji link' })).toBeInTheDocument();
  });

  it('arms a persisted 60s cooldown after sending, disabling the button on the next render', async () => {
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(<LoginScreen initialView="forgot" />, {
      route: '/forgot-password',
    });

    await user.type(screen.getByLabelText('Email'), 'vlasnik@lokal.test');
    await user.click(screen.getByRole('button', { name: 'Pošalji link' }));

    expect(await screen.findByText('Link za resetovanje je poslat.')).toBeInTheDocument();
    expect(localStorage.getItem('klopino.forgotSentAt')).not.toBeNull();
    unmount();

    renderWithProviders(<LoginScreen initialView="forgot" />, {
      route: '/forgot-password',
    });

    const cooldownButton = screen.getByRole('button', { name: /Sačekajte \d+s/ });
    expect(cooldownButton).toBeDisabled();
  });

  it('disables the send button while the request is in flight, preventing a double POST', async () => {
    const user = userEvent.setup();
    let resolveFetch: ((value: undefined) => void) | undefined;
    apiFetchMock.mockReset();
    apiFetchMock.mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      }),
    );
    renderWithProviders(<LoginScreen initialView="forgot" />, {
      route: '/forgot-password',
    });

    await user.type(screen.getByLabelText('Email'), 'vlasnik@lokal.test');
    const submit = screen.getByRole('button', { name: 'Pošalji link' });
    await user.click(submit);

    expect(submit).toBeDisabled();
    await user.click(submit);
    expect(apiFetchMock).toHaveBeenCalledTimes(1);

    resolveFetch?.(undefined);
    expect(await screen.findByText('Link za resetovanje je poslat.')).toBeInTheDocument();
  });
});
