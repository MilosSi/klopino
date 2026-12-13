import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Button } from './button';

/**
 * THE table (every table in the app is this one component, no
 * page invents its own). Anatomy lifted from the v3 Izveštaji table: mono
 * uppercase headers on bg-bg, VISIBLE sort indicators (↕ / ↑ / ↓), hairline
 * row borders, right-aligned numeric columns, a 12-per-page footer. Sorting
 * and pagination stay controlled by the caller (the data logic differs per
 * page); this renders. i18n-agnostic — every text arrives as a prop.
 */
export interface DataTableColumn<Row> {
  key: string;
  /** Already-translated header text. */
  label: string;
  sortable?: boolean;
  align?: 'right';
  render: (row: Row) => ReactNode;
  /** Extra classes for body cells of this column (e.g. `tabular-nums`). */
  cellClassName?: string;
}

export interface DataTableSort {
  key: string;
  desc: boolean;
  /** Called with the clicked column key; the caller flips direction/key. */
  onChange: (key: string) => void;
}

export interface DataTablePagination {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  /** Already-formatted "page X of Y" text. */
  pageLabel: string;
  prevText: string;
  nextText: string;
  prevAriaLabel: string;
  nextAriaLabel: string;
  /**
   * Opt-in admin footer: mono range label on the left, chevrons +
   * page-number buttons on the right. The default (undefined) keeps the
   * original prev/next text buttons the venue pages render.
   */
  variant?: 'numbered';
  /** Already-formatted "1–12 od 42 · 12 po strani" text (numbered variant). */
  rangeLabel?: string;
}

/** Up to 7 page numbers; beyond that a 7-wide window around the current page. */
function pageWindow(page: number, pageCount: number): number[] {
  const width = Math.min(7, pageCount);
  const start = Math.min(Math.max(1, page - 3), pageCount - width + 1);
  return Array.from({ length: width }, (_, index) => start + index);
}

function Chevron({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <polyline points={direction === 'left' ? '14 6 8 12 14 18' : '10 6 16 12 10 18'} />
    </svg>
  );
}

/** The numbered footer: always rendered, even for one page. */
function NumberedFooter({ pagination }: { pagination: DataTablePagination }) {
  const { page, pageCount, onPageChange } = pagination;
  return (
    <div className="flex items-center justify-between gap-4 border-t border-border bg-bg px-[22px] py-3">
      <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted tabular-nums">
        {pagination.rangeLabel}
      </span>
      <span className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          aria-label={pagination.prevAriaLabel}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="flex h-[30px] w-[30px] items-center justify-center rounded-[9px] border border-border bg-surface text-muted disabled:opacity-50"
        >
          <Chevron direction="left" />
        </button>
        {pageWindow(page, pageCount).map((pageNumber) => (
          <button
            key={pageNumber}
            type="button"
            aria-current={pageNumber === page ? 'page' : undefined}
            onClick={() => onPageChange(pageNumber)}
            className={cn(
              'flex h-[30px] min-w-[30px] items-center justify-center rounded-[9px] px-2 text-[13px] tabular-nums',
              pageNumber === page
                ? 'bg-primary-strong font-bold text-on-primary'
                : 'border border-border bg-surface font-semibold text-muted',
            )}
          >
            {pageNumber}
          </button>
        ))}
        <button
          type="button"
          disabled={page >= pageCount}
          aria-label={pagination.nextAriaLabel}
          onClick={() => onPageChange(Math.min(pageCount, page + 1))}
          className="flex h-[30px] w-[30px] items-center justify-center rounded-[9px] border border-border bg-surface text-muted disabled:opacity-50"
        >
          <Chevron direction="right" />
        </button>
      </span>
    </div>
  );
}

function SortHeader({
  label,
  active,
  desc,
  align,
  padding,
  onClick,
}: {
  label: string;
  active: boolean;
  desc: boolean;
  align?: 'right';
  padding?: string;
  onClick: () => void;
}) {
  return (
    <th
      scope="col"
      aria-sort={active ? (desc ? 'descending' : 'ascending') : 'none'}
      className={cn(
        padding ?? 'px-4 py-2.5 first:pl-5 last:pr-5',
        'font-medium',
        align === 'right' && 'text-right',
      )}
    >
      <button
        type="button"
        onClick={onClick}
        className={cn(
          'inline-flex items-center gap-1 font-mono uppercase tracking-[0.08em] transition-colors hover:text-ink',
          active && 'text-ink',
        )}
      >
        {label}
        {/* Sortable is VISIBLE: inactive columns show a faint ↕, the active
            one its direction — otherwise they read as plain labels. */}
        <span aria-hidden="true" className={active ? undefined : 'opacity-50'}>
          {active ? (desc ? '↓' : '↑') : '↕'}
        </span>
      </button>
    </th>
  );
}

export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  emptyText,
  sort,
  pagination,
  cellPadding,
  headerCellPadding,
  headerRowClassName,
  onRowClick,
  rowClassName,
  trailingRow,
}: {
  columns: DataTableColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  emptyText: string;
  sort?: DataTableSort;
  pagination?: DataTablePagination;
  /** Opt-in body-cell padding classes replacing the default (admin: `px-[22px] py-[13px]`). */
  cellPadding?: string;
  /** Opt-in header-cell padding classes replacing the default. */
  headerCellPadding?: string;
  /** Opt-in extra classes for the header row (e.g. `text-[10px] border-y`). */
  headerRowClassName?: string;
  /**
   * Opt-in whole-row navigation (admin Sporovi). Keyboard access must come
   * from a real link inside a cell — this only adds the pointer affordance.
   */
  onRowClick?: (row: Row) => void;
  /** Opt-in per-row extra classes (admin: suspended rows on surface-2). */
  rowClassName?: (row: Row) => string | undefined;
  /**
   * Opt-in extra `<tr>` rendered after the data rows (admin chain detail:
   * the „Ukupno lanac" totals row). The caller owns its cells and styling.
   */
  trailingRow?: ReactNode;
}) {
  if (rows.length === 0) {
    return <p className="px-5 py-6 text-sm text-muted">{emptyText}</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr
            className={cn(
              'bg-bg font-mono text-[11px] uppercase tracking-[0.08em] text-muted',
              headerRowClassName,
            )}
          >
            {columns.map((column) =>
              column.sortable && sort ? (
                <SortHeader
                  key={column.key}
                  label={column.label}
                  active={sort.key === column.key}
                  desc={sort.desc}
                  align={column.align}
                  padding={headerCellPadding}
                  onClick={() => sort.onChange(column.key)}
                />
              ) : (
                <th
                  key={column.key}
                  scope="col"
                  className={cn(
                    headerCellPadding ?? 'px-4 py-2.5 first:pl-5 last:pr-5',
                    'font-medium',
                    column.align === 'right' && 'text-right',
                  )}
                >
                  {column.label}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              className={cn(
                'border-t border-border',
                onRowClick && 'cursor-pointer',
                rowClassName?.(row),
              )}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
            >
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={cn(
                    cellPadding ?? 'px-4 py-3 first:pl-5 last:pr-5',
                    column.align === 'right' && 'text-right',
                    column.cellClassName,
                  )}
                >
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
          {trailingRow}
        </tbody>
      </table>
      {pagination?.variant === 'numbered' ? (
        <NumberedFooter pagination={pagination} />
      ) : pagination && pagination.pageCount > 1 ? (
        <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3">
          <span className="text-[13px] text-muted tabular-nums">{pagination.pageLabel}</span>
          <span className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={pagination.page <= 1}
              aria-label={pagination.prevAriaLabel}
              onClick={() => pagination.onPageChange(Math.max(1, pagination.page - 1))}
            >
              {pagination.prevText}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={pagination.page >= pagination.pageCount}
              aria-label={pagination.nextAriaLabel}
              onClick={() =>
                pagination.onPageChange(Math.min(pagination.pageCount, pagination.page + 1))
              }
            >
              {pagination.nextText}
            </Button>
          </span>
        </div>
      ) : null}
    </div>
  );
}
