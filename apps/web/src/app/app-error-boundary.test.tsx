import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '../i18n';
import { AppErrorBoundary } from './app-error-boundary';

function Bomb(): never {
  throw new Error('render boom');
}

describe('AppErrorBoundary', () => {
  it('renders its children when nothing throws (smoke: no DSN, Sentry never initialized)', () => {
    render(
      <AppErrorBoundary>
        <p>sve radi</p>
      </AppErrorBoundary>,
    );
    expect(screen.getByText('sve radi')).toBeInTheDocument();
  });

  it('shows the Serbian fallback with a reload affordance when a child render throws', () => {
    // React logs the componentDidCatch error loudly — silence it for the test.
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      render(
        <AppErrorBoundary>
          <Bomb />
        </AppErrorBoundary>,
      );
    } finally {
      spy.mockRestore();
    }
    expect(screen.getByText('Nešto je pošlo naopako. Osveži stranicu.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Osveži stranicu' })).toBeInTheDocument();
  });
});
