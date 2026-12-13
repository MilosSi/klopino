import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import '../i18n';
import { DateRangePicker } from './date-range-picker';

/** Select a day by the stable `data-day` gridcell attribute (see date-picker.test). */
function dayButton(iso: string): HTMLButtonElement {
  const grid = screen.getByRole('grid');
  const button = grid.querySelector(`[data-day="${iso}"] .rdp-day_button`);
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error(`day ${iso} is not a button in the calendar`);
  }
  return button;
}

describe('DateRangePicker', () => {
  it('shows the placeholder when both ends are empty', () => {
    render(
      <DateRangePicker
        from=""
        to=""
        onChange={vi.fn()}
        ariaLabel="Za kada"
        placeholder="Bilo kada"
        clearLabel="Poništi"
      />,
    );
    expect(screen.getByRole('button', { name: 'Za kada' })).toHaveTextContent('Bilo kada');
  });

  it('reports a normalized from<=to range after two clicks and closes', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    // Seed a range so the calendar opens on a known month (July 2026); the first
    // click still starts a fresh draft (no in-progress draft on open).
    render(
      <DateRangePicker
        from="2026-07-05"
        to="2026-07-06"
        onChange={onChange}
        ariaLabel="Za kada"
        placeholder="Bilo kada"
        clearLabel="Poništi"
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Za kada' }));
    await screen.findByRole('grid');
    // Click later day first, then earlier — the component normalizes from<=to.
    await user.click(dayButton('2026-07-20'));
    await user.click(dayButton('2026-07-10'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ from: '2026-07-10', to: '2026-07-20' });
    // Popover closed after the completed range.
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
  });

  it('renders the clear control for a set range and clears both ends', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DateRangePicker
        from="2026-07-10"
        to="2026-07-20"
        onChange={onChange}
        ariaLabel="Za kada"
        placeholder="Bilo kada"
        clearLabel="Poništi"
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Za kada' });
    expect(trigger).toHaveTextContent('10.07.2026');
    expect(trigger).toHaveTextContent('20.07.2026');

    await user.click(screen.getByRole('button', { name: 'Poništi' }));
    expect(onChange).toHaveBeenCalledWith({ from: '', to: '' });
  });

  it('starts a FRESH draft when the popover is reopened after a completed range', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DateRangePicker
        from="2026-07-05"
        to="2026-07-06"
        onChange={onChange}
        ariaLabel="Za kada"
        placeholder="Bilo kada"
        clearLabel="Poništi"
      />,
    );

    // Complete a range (two clicks) — onChange fires and the popover closes.
    await user.click(screen.getByRole('button', { name: 'Za kada' }));
    await screen.findByRole('grid');
    await user.click(dayButton('2026-07-10'));
    await user.click(dayButton('2026-07-20'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();

    // Reopen and click a single day: this must start a brand-new draft, not
    // extend the previously committed 10–20 range.
    await user.click(screen.getByRole('button', { name: 'Za kada' }));
    await screen.findByRole('grid');
    await user.click(dayButton('2026-07-25'));

    // No second onChange yet — a single in-progress day is not a completed range.
    expect(onChange).toHaveBeenCalledTimes(1);
    // The old committed range is NOT selected/extended: 2026-07-15 (inside the
    // old range) is not marked selected in this fresh draft.
    const middle = screen.getByRole('grid').querySelector('[data-day="2026-07-15"]');
    expect(middle?.getAttribute('aria-selected')).not.toBe('true');
  });

  it('leaves the committed value untouched when a mid-draft popover is closed', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DateRangePicker
        from="2026-07-10"
        to="2026-07-20"
        onChange={onChange}
        ariaLabel="Za kada"
        placeholder="Bilo kada"
        clearLabel="Poništi"
      />,
    );

    // Open, start a new draft (one click), then abandon it by closing.
    await user.click(screen.getByRole('button', { name: 'Za kada' }));
    await screen.findByRole('grid');
    await user.click(dayButton('2026-07-25'));
    expect(onChange).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();

    // Trigger still shows the original committed range, untouched.
    const trigger = screen.getByRole('button', { name: 'Za kada' });
    expect(trigger).toHaveTextContent('10.07.2026');
    expect(trigger).toHaveTextContent('20.07.2026');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows no clear control when both ends are empty', () => {
    render(
      <DateRangePicker
        from=""
        to=""
        onChange={vi.fn()}
        ariaLabel="Za kada"
        placeholder="Bilo kada"
        clearLabel="Poništi"
      />,
    );
    expect(screen.queryByRole('button', { name: 'Poništi' })).not.toBeInTheDocument();
  });
});
