import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import '../i18n';
import { DatePicker } from './date-picker';

/**
 * react-day-picker labels each day button with the full localized date, so we
 * select by the stable `data-day="YYYY-MM-DD"` on the gridcell (this component's
 * observable contract is the emitted ISO, not the calendar's internal markup).
 */
function dayButton(iso: string): HTMLButtonElement {
  const grid = screen.getByRole('grid');
  const button = grid.querySelector(`[data-day="${iso}"] .rdp-day_button`);
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error(`day ${iso} is not a button in the calendar`);
  }
  return button;
}

describe('DatePicker', () => {
  it('shows the placeholder when empty and the formatted date when set', () => {
    const { unmount } = render(
      <DatePicker value="" onChange={vi.fn()} ariaLabel="Datum" placeholder="Izaberi datum" />,
    );
    expect(screen.getByRole('button', { name: 'Datum' })).toHaveTextContent('Izaberi datum');
    unmount();

    render(
      <DatePicker
        value="2026-07-15"
        onChange={vi.fn()}
        ariaLabel="Datum"
        placeholder="Izaberi datum"
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Datum' });
    expect(trigger).toHaveTextContent('15.07.2026');
    expect(trigger).not.toHaveTextContent('Izaberi datum');
  });

  it('opens the popover and reports the clicked day as ISO', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DatePicker value="2026-07-01" onChange={onChange} ariaLabel="Datum" placeholder="—" />);

    await user.click(screen.getByRole('button', { name: 'Datum' }));
    await screen.findByRole('grid');
    await user.click(dayButton('2026-07-15'));
    expect(onChange).toHaveBeenCalledWith('2026-07-15');
  });

  it('disables days before `min`', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DatePicker
        value="2026-07-10"
        min="2026-07-10"
        onChange={onChange}
        ariaLabel="Datum"
        placeholder="—"
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Datum' }));
    await screen.findByRole('grid');
    const earlier = dayButton('2026-07-05');
    expect(earlier).toBeDisabled();
    await user.click(earlier);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('disables days after `max`', async () => {
    const user = userEvent.setup();
    render(
      <DatePicker
        value="2026-07-10"
        max="2026-07-10"
        onChange={vi.fn()}
        ariaLabel="Datum"
        placeholder="—"
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Datum' }));
    await screen.findByRole('grid');
    expect(dayButton('2026-07-20')).toBeDisabled();
  });
});
