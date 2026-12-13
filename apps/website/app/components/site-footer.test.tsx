import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SiteFooter } from './site-footer';

const COLUMNS = [
  {
    heading: 'Proizvod',
    items: [{ label: 'Kako radi', href: '/#kako' }],
  },
  {
    heading: 'Kontakt',
    items: [{ label: 'Bez linka' }],
  },
];

describe('SiteFooter', () => {
  it('renders the given tagline', () => {
    render(<SiteFooter tagline="Dobra hrana ne završava u kanti." columns={[]} bottomItems={[]} />);
    expect(screen.getByText('Dobra hrana ne završava u kanti.')).toBeInTheDocument();
  });

  it('renders each column heading and its items', () => {
    render(<SiteFooter tagline="" columns={COLUMNS} bottomItems={[]} />);
    expect(screen.getByText('Proizvod')).toBeInTheDocument();
    expect(screen.getByText('Kontakt')).toBeInTheDocument();
  });

  it('renders a column item with href as a link', () => {
    render(<SiteFooter tagline="" columns={COLUMNS} bottomItems={[]} />);
    expect(screen.getByRole('link', { name: 'Kako radi' })).toHaveAttribute('href', '/#kako');
  });

  it('renders a column item without href as plain text, not a link', () => {
    render(<SiteFooter tagline="" columns={COLUMNS} bottomItems={[]} />);
    expect(screen.queryByRole('link', { name: 'Bez linka' })).toBeNull();
    expect(screen.getByText('Bez linka')).toBeInTheDocument();
  });

  it('renders each bottomItems entry in the bottom bar', () => {
    render(
      <SiteFooter tagline="" columns={[]} bottomItems={['© 2026 Klopino', 'Beograd, Srbija']} />,
    );
    expect(screen.getByText('© 2026 Klopino')).toBeInTheDocument();
    expect(screen.getByText('Beograd, Srbija')).toBeInTheDocument();
  });
});
