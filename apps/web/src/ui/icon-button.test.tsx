import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';
import { PencilSimple } from '@phosphor-icons/react';
import { IconButton } from './icon-button';

describe('IconButton', () => {
  it('exposes the label as accessible name AND tooltip (icon-only affordance)', () => {
    render(
      <IconButton label="Izmeni" onClick={() => undefined}>
        <PencilSimple />
      </IconButton>,
    );
    const button = screen.getByRole('button', { name: 'Izmeni' });
    expect(button).toHaveAttribute('title', 'Izmeni');
  });

  it('fires onClick; a disabled one does not', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { rerender } = render(
      <IconButton label="Izmeni" onClick={onClick}>
        <PencilSimple />
      </IconButton>,
    );
    await user.click(screen.getByRole('button', { name: 'Izmeni' }));
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <IconButton label="Izmeni" onClick={onClick} disabled>
        <PencilSimple />
      </IconButton>,
    );
    await user.click(screen.getByRole('button', { name: 'Izmeni' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('has no axe violations (neutral + danger)', async () => {
    const { container } = render(
      <>
        <IconButton label="Izmeni" onClick={() => undefined}>
          <PencilSimple />
        </IconButton>
        <IconButton label="Ukloni pristup" variant="danger" onClick={() => undefined}>
          <PencilSimple />
        </IconButton>
      </>,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
