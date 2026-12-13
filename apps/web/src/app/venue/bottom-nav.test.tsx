import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import '../../i18n';
import { renderWithProviders } from '../../test/render';
import { BottomNav } from './bottom-nav';

// Six sections outgrew the fixed tab bar: on phones the nav is a slim
// bar — current section name + a „Meni" button — opening a slide-up drawer.
describe('BottomNav — menu button + drawer', () => {
  it('shows the active section and a menu button; the drawer starts closed', () => {
    renderWithProviders(<BottomNav />, { route: '/venue/reports' });

    const bar = screen.getByRole('navigation');
    expect(bar).toHaveTextContent('Izveštaji');
    expect(screen.getByRole('button', { name: 'Meni' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Zaposleni' })).not.toBeInTheDocument();
  });

  it('opens a drawer with all six sections', async () => {
    const user = userEvent.setup();
    renderWithProviders(<BottomNav />, { route: '/venue' });

    await user.click(screen.getByRole('button', { name: 'Meni' }));
    for (const label of ['Pregled', 'Danas', 'Lokali', 'Ponuda', 'Zaposleni']) {
      expect(await screen.findByRole('link', { name: label })).toBeInTheDocument();
    }
    // Izveštaji is a group: a non-interactive eyebrow label, not a link.
    expect(screen.getByText('Izveštaji')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Izveštaji' })).not.toBeInTheDocument();
  });

  it('the drawer expands Izveštaji into Finansijski izveštaj and Napomene sub-links', async () => {
    const user = userEvent.setup();
    renderWithProviders(<BottomNav />, { route: '/venue' });

    await user.click(screen.getByRole('button', { name: 'Meni' }));
    expect(await screen.findByRole('link', { name: 'Finansijski izveštaj' })).toHaveAttribute(
      'href',
      '/venue/reports/finance',
    );
    expect(screen.getByRole('link', { name: 'Napomene' })).toHaveAttribute(
      'href',
      '/venue/reports/notes',
    );
  });

  it('the drawer includes a „Moj profil" item linking to the profile page', async () => {
    const user = userEvent.setup();
    renderWithProviders(<BottomNav />, { route: '/venue' });

    await user.click(screen.getByRole('button', { name: 'Meni' }));
    expect(await screen.findByRole('link', { name: 'Moj profil' })).toHaveAttribute(
      'href',
      '/venue/profile',
    );
  });

  it('picking a section closes the drawer', async () => {
    const user = userEvent.setup();
    renderWithProviders(<BottomNav />, { route: '/venue' });

    await user.click(screen.getByRole('button', { name: 'Meni' }));
    await user.click(await screen.findByRole('link', { name: 'Zaposleni' }));
    expect(screen.queryByRole('link', { name: 'Zaposleni' })).not.toBeInTheDocument();
  });
});
