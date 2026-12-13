import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';
import { MultiCombobox } from './multi-combobox';

const OPTIONS = [
  { value: 'v1', label: 'Pekara Vračar' },
  { value: 'v2', label: 'Pekara Zemun' },
  { value: 'v3', label: 'Pekara Zvezdara' },
];

function setup(values: string[] = [], onValuesChange = vi.fn()) {
  render(
    <MultiCombobox
      values={values}
      onValuesChange={onValuesChange}
      options={OPTIONS}
      ariaLabel="Lokali"
      placeholder="Izaberi lokale"
      searchPlaceholder="Pretraži lokale…"
      emptyText="Nema rezultata."
    />,
  );
  return onValuesChange;
}

describe('MultiCombobox', () => {
  it('shows the placeholder when empty, the selected labels when not', () => {
    const { unmount } = render(
      <MultiCombobox
        values={[]}
        onValuesChange={vi.fn()}
        options={OPTIONS}
        ariaLabel="Lokali"
        placeholder="Izaberi lokale"
        searchPlaceholder="Pretraži lokale…"
        emptyText="Nema rezultata."
      />,
    );
    expect(screen.getByRole('combobox', { name: 'Lokali' })).toHaveTextContent('Izaberi lokale');
    unmount();

    setup(['v1', 'v3']);
    const trigger = screen.getByRole('combobox', { name: 'Lokali' });
    expect(trigger).toHaveTextContent('Pekara Vračar');
    expect(trigger).toHaveTextContent('Pekara Zvezdara');
  });

  it('toggles a value on and stays open for the next pick', async () => {
    const user = userEvent.setup();
    const onValuesChange = setup(['v1']);

    await user.click(screen.getByRole('combobox', { name: 'Lokali' }));
    await user.click(await screen.findByText('Pekara Zemun'));
    expect(onValuesChange).toHaveBeenCalledWith(['v1', 'v2']);
    // Still open — multi-select does not close per pick.
    expect(screen.getByText('Pekara Zvezdara')).toBeInTheDocument();
  });

  it('toggles a selected value off', async () => {
    const user = userEvent.setup();
    const onValuesChange = setup(['v1', 'v2']);

    await user.click(screen.getByRole('combobox', { name: 'Lokali' }));
    const listbox = await screen.findByRole('listbox');
    await user.click(within(listbox).getByText('Pekara Vračar'));
    expect(onValuesChange).toHaveBeenCalledWith(['v2']);
  });

  it('filters options by search', async () => {
    const user = userEvent.setup();
    setup([]);

    await user.click(screen.getByRole('combobox', { name: 'Lokali' }));
    await user.type(await screen.findByPlaceholderText('Pretraži lokale…'), 'zemun');
    expect(screen.getByText('Pekara Zemun')).toBeInTheDocument();
    expect(screen.queryByText('Pekara Vračar')).not.toBeInTheDocument();
  });

  it('renders no select-all row when selectAllLabel is undefined', async () => {
    const user = userEvent.setup();
    setup([]);

    await user.click(screen.getByRole('combobox', { name: 'Lokali' }));
    await screen.findByText('Pekara Zemun');
    expect(screen.queryByRole('button', { name: 'Svi lokali' })).not.toBeInTheDocument();
  });

  it('selects all options when the select-all row is clicked (none selected)', async () => {
    const user = userEvent.setup();
    const onValuesChange = vi.fn();
    render(
      <MultiCombobox
        values={[]}
        onValuesChange={onValuesChange}
        options={OPTIONS}
        ariaLabel="Lokali"
        placeholder="Izaberi lokale"
        searchPlaceholder="Pretraži lokale…"
        emptyText="Nema rezultata."
        selectAllLabel="Svi lokali"
      />,
    );

    await user.click(screen.getByRole('combobox', { name: 'Lokali' }));
    await user.click(await screen.findByRole('button', { name: 'Svi lokali' }));
    expect(onValuesChange).toHaveBeenCalledWith(['v1', 'v2', 'v3']);
  });

  it('clears all options when the select-all row is clicked (all selected)', async () => {
    const user = userEvent.setup();
    const onValuesChange = vi.fn();
    render(
      <MultiCombobox
        values={['v1', 'v2', 'v3']}
        onValuesChange={onValuesChange}
        options={OPTIONS}
        ariaLabel="Lokali"
        placeholder="Izaberi lokale"
        searchPlaceholder="Pretraži lokale…"
        emptyText="Nema rezultata."
        selectAllLabel="Svi lokali"
      />,
    );

    await user.click(screen.getByRole('combobox', { name: 'Lokali' }));
    await user.click(await screen.findByRole('button', { name: 'Svi lokali' }));
    expect(onValuesChange).toHaveBeenCalledWith([]);
  });

  it('select-all acts only on the filtered options while searching', async () => {
    const user = userEvent.setup();
    const onValuesChange = vi.fn();
    render(
      <MultiCombobox
        values={['v1']}
        onValuesChange={onValuesChange}
        options={OPTIONS}
        ariaLabel="Lokali"
        placeholder="Izaberi lokale"
        searchPlaceholder="Pretraži lokale…"
        emptyText="Nema rezultata."
        selectAllLabel="Svi lokali"
      />,
    );

    await user.click(screen.getByRole('combobox', { name: 'Lokali' }));
    await user.type(await screen.findByPlaceholderText('Pretraži lokale…'), 'zemun');
    await user.click(await screen.findByRole('button', { name: 'Svi lokali' }));
    expect(onValuesChange).toHaveBeenCalledWith(['v1', 'v2']);
  });

  it('select-all clears only the matching selected value while searching', async () => {
    const user = userEvent.setup();
    const onValuesChange = vi.fn();
    render(
      <MultiCombobox
        values={['v1', 'v3']}
        onValuesChange={onValuesChange}
        options={OPTIONS}
        ariaLabel="Lokali"
        placeholder="Izaberi lokale"
        searchPlaceholder="Pretraži lokale…"
        emptyText="Nema rezultata."
        selectAllLabel="Svi lokali"
      />,
    );

    await user.click(screen.getByRole('combobox', { name: 'Lokali' }));
    // Query matches only 'Pekara Vračar' (v1), which is already selected —
    // select-all clears the matching value and leaves the other selection.
    await user.type(await screen.findByPlaceholderText('Pretraži lokale…'), 'vračar');
    await user.click(await screen.findByRole('button', { name: 'Svi lokali' }));
    expect(onValuesChange).toHaveBeenCalledWith(['v3']);
  });

  it('resets the query and restores all options after close + reopen', async () => {
    const user = userEvent.setup();
    setup([]);

    const trigger = screen.getByRole('combobox', { name: 'Lokali' });
    await user.click(trigger);
    await user.type(await screen.findByPlaceholderText('Pretraži lokale…'), 'zemun');
    expect(screen.queryByText('Pekara Vračar')).not.toBeInTheDocument();

    // Close via Escape, then reopen.
    await user.keyboard('{Escape}');
    await user.click(trigger);

    const input = await screen.findByPlaceholderText('Pretraži lokale…');
    expect(input).toHaveValue('');
    expect(screen.getByText('Pekara Vračar')).toBeInTheDocument();
    expect(screen.getByText('Pekara Zemun')).toBeInTheDocument();
    expect(screen.getByText('Pekara Zvezdara')).toBeInTheDocument();
  });

  it('has no axe violations while open', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <MultiCombobox
        values={['v1']}
        onValuesChange={vi.fn()}
        options={OPTIONS}
        ariaLabel="Lokali"
        placeholder="Izaberi lokale"
        searchPlaceholder="Pretraži lokale…"
        emptyText="Nema rezultata."
      />,
    );
    await user.click(screen.getByRole('combobox', { name: 'Lokali' }));
    await screen.findByText('Pekara Zemun');
    // The popover renders in a portal on <body>; the "region" landmark rule is
    // an artifact of auditing a bare fragment, not a component violation.
    expect(
      await axe(container.ownerDocument.body, {
        rules: { region: { enabled: false } },
      }),
    ).toHaveNoViolations();
  });
});
