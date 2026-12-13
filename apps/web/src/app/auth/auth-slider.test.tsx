import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import '../../i18n';
import { AuthSlider } from './auth-slider';

describe('AuthSlider', () => {
  it('shows six value-prop slides, one at a time', () => {
    const { container } = render(<AuthSlider />);
    const slides = container.querySelectorAll('[data-slide]');
    expect(slides).toHaveLength(6);
    expect(container.querySelectorAll('[data-slide][aria-hidden="false"]')).toHaveLength(1);
    expect(screen.getByText('Nijedan obrok ne završi u kanti.')).toBeInTheDocument();
  });

  it('draws every slide from brand colours and icons, never from a photo', () => {
    const { container } = render(<AuthSlider />);
    for (const slide of container.querySelectorAll<HTMLElement>('[data-slide]')) {
      expect(slide.style.backgroundImage).not.toContain('url(');
      expect(slide.querySelector('[data-part="art"] svg')).not.toBeNull();
    }
    expect(container.querySelector('img')).toBeNull();
  });

  it('jumps to a slide from its indicator', async () => {
    const { container } = render(<AuthSlider />);
    await userEvent.click(screen.getByRole('button', { name: 'Veći prihod' }));
    const active = container.querySelector('[data-slide][aria-hidden="false"]');
    expect(active).toHaveAttribute('data-slide', 'revenue');
  });
});
