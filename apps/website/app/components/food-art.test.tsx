import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FoodArt } from './food-art';
import { BreadIcon } from './food-icons';

describe('FoodArt', () => {
  it('is an image with the given label when it carries meaning', () => {
    render(<FoodArt icon={BreadIcon} tone="amber" label="Kolači" />);
    const art = screen.getByRole('img', { name: 'Kolači' });
    expect(art).toBeInTheDocument();
    expect(art).toHaveAttribute('data-tone', 'amber');
  });

  it('is hidden from assistive tech when it is decoration only', () => {
    const { container } = render(<FoodArt icon={BreadIcon} tone="peach" />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('draws the main icon over a scatter of smaller ones', () => {
    const { container } = render(<FoodArt icon={BreadIcon} tone="terracotta" />);
    expect(container.querySelector('[data-part="main"] svg')).not.toBeNull();
    expect(container.querySelectorAll('[data-part="scatter"] svg').length).toBeGreaterThan(0);
  });

  it('can omit the scatter for small sizes', () => {
    const { container } = render(<FoodArt icon={BreadIcon} tone="peach" scatter={false} />);
    expect(container.querySelector('[data-part="scatter"]')).toBeNull();
  });
});
