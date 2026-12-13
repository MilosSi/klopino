import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';
import { DataTable, type DataTableColumn } from './table';

interface Row {
  id: string;
  name: string;
  total: number;
}

const ROWS: Row[] = [
  { id: 'r1', name: 'Vračar', total: 1200 },
  { id: 'r2', name: 'Zemun', total: 400 },
];

const COLUMNS: DataTableColumn<Row>[] = [
  { key: 'name', label: 'LOKAL', sortable: true, render: (row) => row.name },
  {
    key: 'total',
    label: 'UKUPNO',
    sortable: true,
    align: 'right',
    render: (row) => `${row.total} RSD`,
  },
  { key: 'note', label: 'NAPOMENA', render: () => 'n/a' },
];

describe('DataTable', () => {
  it('renders headers and cell content through column renderers', () => {
    render(
      <DataTable columns={COLUMNS} rows={ROWS} rowKey={(row) => row.id} emptyText="Prazno." />,
    );
    const table = screen.getByRole('table');
    expect(within(table).getByText('LOKAL')).toBeInTheDocument();
    expect(within(table).getByText('Vračar')).toBeInTheDocument();
    expect(within(table).getByText('400 RSD')).toBeInTheDocument();
  });

  it('marks the active sort column and reports clicks; non-sortable columns are plain', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DataTable
        columns={COLUMNS}
        rows={ROWS}
        rowKey={(row) => row.id}
        emptyText="Prazno."
        sort={{ key: 'name', desc: false, onChange }}
      />,
    );

    const nameHeader = screen.getByRole('columnheader', { name: /LOKAL/ });
    expect(nameHeader).toHaveAttribute('aria-sort', 'ascending');
    const totalHeader = screen.getByRole('columnheader', { name: /UKUPNO/ });
    expect(totalHeader).toHaveAttribute('aria-sort', 'none');
    // Non-sortable column exposes no sort button.
    const noteHeader = screen.getByRole('columnheader', { name: 'NAPOMENA' });
    expect(within(noteHeader).queryByRole('button')).not.toBeInTheDocument();

    await user.click(within(totalHeader).getByRole('button'));
    expect(onChange).toHaveBeenCalledWith('total');
  });

  it('shows the empty state instead of a table when there are no rows', () => {
    render(<DataTable columns={COLUMNS} rows={[]} rowKey={(row) => row.id} emptyText="Prazno." />);
    expect(screen.getByText('Prazno.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('renders pagination controls only when there is more than one page', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    const pagination = {
      page: 1,
      pageCount: 3,
      onPageChange,
      pageLabel: 'Strana 1 od 3',
      prevText: 'Prethodna',
      nextText: 'Sledeća',
      prevAriaLabel: 'Prethodna strana',
      nextAriaLabel: 'Sledeća strana',
    };
    const { rerender } = render(
      <DataTable
        columns={COLUMNS}
        rows={ROWS}
        rowKey={(row) => row.id}
        emptyText="Prazno."
        pagination={pagination}
      />,
    );

    expect(screen.getByText('Strana 1 od 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prethodna strana' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Sledeća strana' }));
    expect(onPageChange).toHaveBeenCalledWith(2);

    rerender(
      <DataTable
        columns={COLUMNS}
        rows={ROWS}
        rowKey={(row) => row.id}
        emptyText="Prazno."
        pagination={{ ...pagination, pageCount: 1, pageLabel: 'Strana 1 od 1' }}
      />,
    );
    expect(screen.queryByText('Strana 1 od 1')).not.toBeInTheDocument();
  });

  describe('numbered pagination variant', () => {
    const numbered = {
      page: 1,
      pageCount: 4,
      onPageChange: vi.fn(),
      pageLabel: 'Strana 1 od 4',
      prevText: 'Prethodna',
      nextText: 'Sledeća',
      prevAriaLabel: 'Prethodna strana',
      nextAriaLabel: 'Sledeća strana',
      variant: 'numbered' as const,
      rangeLabel: '1–12 od 42 · 12 po strani',
    };

    it('renders the range label and one button per page, the active one marked', () => {
      render(
        <DataTable
          columns={COLUMNS}
          rows={ROWS}
          rowKey={(row) => row.id}
          emptyText="Prazno."
          pagination={numbered}
        />,
      );
      expect(screen.getByText('1–12 od 42 · 12 po strani')).toBeInTheDocument();
      const active = screen.getByRole('button', { name: '1' });
      expect(active).toHaveAttribute('aria-current', 'page');
      expect(screen.getByRole('button', { name: '4' })).not.toHaveAttribute('aria-current');
      // The plain prev/next text buttons of the default variant are gone —
      // chevrons carry the aria labels instead.
      expect(screen.queryByText('Prethodna')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Prethodna strana' })).toBeDisabled();
    });

    it('reports page-number and chevron clicks', async () => {
      const user = userEvent.setup();
      const onPageChange = vi.fn();
      render(
        <DataTable
          columns={COLUMNS}
          rows={ROWS}
          rowKey={(row) => row.id}
          emptyText="Prazno."
          pagination={{ ...numbered, page: 2, onPageChange }}
        />,
      );
      await user.click(screen.getByRole('button', { name: '4' }));
      expect(onPageChange).toHaveBeenCalledWith(4);
      await user.click(screen.getByRole('button', { name: 'Prethodna strana' }));
      expect(onPageChange).toHaveBeenCalledWith(1);
      await user.click(screen.getByRole('button', { name: 'Sledeća strana' }));
      expect(onPageChange).toHaveBeenCalledWith(3);
    });

    it('windows the page buttons around the current page when there are more than 7', () => {
      render(
        <DataTable
          columns={COLUMNS}
          rows={ROWS}
          rowKey={(row) => row.id}
          emptyText="Prazno."
          pagination={{ ...numbered, page: 5, pageCount: 10 }}
        />,
      );
      expect(screen.getByRole('button', { name: '2' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '8' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '1' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '9' })).not.toBeInTheDocument();
    });

    it('keeps the footer visible even when there is a single page', () => {
      render(
        <DataTable
          columns={COLUMNS}
          rows={ROWS}
          rowKey={(row) => row.id}
          emptyText="Prazno."
          pagination={{ ...numbered, pageCount: 1, rangeLabel: '1–2 od 2 · 12 po strani' }}
        />,
      );
      expect(screen.getByText('1–2 od 2 · 12 po strani')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '1' })).toBeInTheDocument();
    });
  });

  it('has no axe violations', async () => {
    const { container } = render(
      <DataTable
        columns={COLUMNS}
        rows={ROWS}
        rowKey={(row) => row.id}
        emptyText="Prazno."
        sort={{ key: 'name', desc: true, onChange: () => undefined }}
      />,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
