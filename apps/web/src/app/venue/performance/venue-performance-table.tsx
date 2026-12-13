import type { VenuePerformanceRow, VenuePerformanceStatus } from '@so/contracts';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../../lib/cn';
import { formatNumber, formatPercent, formatPrice } from '../../../lib/format';
import { paginate } from '../../../lib/paginate';
import { Badge } from '../../../ui/badge';
import { Card } from '../../../ui/card';
import { Input } from '../../../ui/input';
import { DataTable, type DataTableColumn } from '../../../ui/table';
import {
  filterVenues,
  sortVenues,
  type PerformanceSort,
  type PerformanceSortKey,
} from './performance-logic';

const PAGE_SIZE = 12;

const STATUS_TONE: Record<VenuePerformanceStatus, 'success' | 'warning' | 'danger'> = {
  EXCELLENT: 'success',
  AVERAGE: 'warning',
  NEEDS_ATTENTION: 'danger',
};

const SORTABLE_KEYS: readonly PerformanceSortKey[] = [
  'name',
  'published',
  'sold',
  'sellThroughRate',
  'diffFromChainPp',
  'revenue',
];

function DiffCell({ diff }: { diff: number | null }) {
  if (diff === null) return <span className="text-muted">—</span>;
  const pp = Math.round(Math.abs(diff) * 100);
  // Sub-0.5pp diffs round to 0 — never paint a "+0 pp"/"−0 pp" as if it moved.
  if (pp === 0) {
    return <span className="font-semibold tabular-nums text-muted">0 pp</span>;
  }
  return (
    <span
      className={cn(
        'font-semibold tabular-nums',
        diff > 0 ? 'text-success-ink' : 'text-danger-ink',
      )}
    >
      {diff > 0 ? '+' : '−'}
      {pp} pp
    </span>
  );
}

/** „Performanse lokala" — the shared DataTable with client-side sort/search/filter. */
export function VenuePerformanceTable({
  rows,
  language,
  onPick,
}: {
  rows: readonly VenuePerformanceRow[] | undefined;
  language: string;
  onPick: (venueId: string) => void;
}) {
  const { t } = useTranslation('venue');
  const [sort, setSort] = useState<PerformanceSort>({ key: 'revenue', desc: true });
  const [search, setSearch] = useState('');
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [page, setPage] = useState(1);
  const searchId = useId();

  const filtered = filterVenues(rows ?? [], search, attentionOnly);
  const sorted = sortVenues(filtered, sort);
  const paged = paginate(sorted, page, PAGE_SIZE);

  const columns: DataTableColumn<VenuePerformanceRow>[] = [
    {
      key: 'name',
      label: t('performance.col.venue'),
      sortable: true,
      render: (row) => (
        <button
          type="button"
          onClick={() => onPick(row.venueId)}
          className="text-left text-[15px] font-semibold text-ink transition-colors hover:text-primary-text"
        >
          {row.name}
        </button>
      ),
    },
    {
      key: 'published',
      label: t('performance.col.published'),
      sortable: true,
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) => formatNumber(row.published, language),
    },
    {
      key: 'sold',
      label: t('performance.col.sold'),
      sortable: true,
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) => formatNumber(row.sold, language),
    },
    {
      key: 'sellThroughRate',
      label: t('performance.col.sellThrough'),
      sortable: true,
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) =>
        row.sellThroughRate === null ? (
          <span className="text-muted">—</span>
        ) : (
          formatPercent(row.sellThroughRate, language)
        ),
    },
    {
      key: 'diffFromChainPp',
      label: t('performance.col.diff'),
      sortable: true,
      align: 'right',
      render: (row) => <DiffCell diff={row.diffFromChainPp} />,
    },
    {
      key: 'revenue',
      label: t('performance.col.revenue'),
      sortable: true,
      align: 'right',
      cellClassName: 'tabular-nums font-semibold',
      render: (row) => formatPrice(row.revenue, language),
    },
    {
      key: 'status',
      label: t('performance.col.status'),
      render: (row) =>
        row.status === null ? (
          <span className="text-muted">
            <span className="sr-only">{t('performance.noBenchmark')}</span>—
          </span>
        ) : (
          <Badge tone={STATUS_TONE[row.status]}>{t(`performance.status.${row.status}`)}</Badge>
        ),
    },
  ];

  return (
    <Card className="zc zc-lg overflow-hidden rounded-[20px] p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pb-4 pt-5">
        <div>
          <h2 className="font-display text-[19px] font-semibold text-ink">
            {t('performance.tableTitle')}
          </h2>
          <p className="text-[12.5px] text-muted">
            {t('performance.tableMeta', { count: filtered.length })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={searchId} className="sr-only">
            {t('performance.searchLabel')}
          </label>
          <Input
            id={searchId}
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder={t('performance.searchPlaceholder')}
            className="h-9 w-52"
          />
          <button
            type="button"
            aria-pressed={attentionOnly}
            onClick={() => {
              setAttentionOnly((previous) => !previous);
              setPage(1);
            }}
            className={cn(
              'h-9 rounded-full border px-3 text-xs font-semibold transition-colors',
              attentionOnly
                ? 'border-danger/40 bg-danger-soft text-danger-ink'
                : 'border-border bg-surface text-muted hover:text-ink',
            )}
          >
            {t('performance.attentionOnly')}
          </button>
        </div>
      </div>
      {rows === undefined ? (
        <div className="mx-6 mb-5 h-24 animate-pulse rounded-lg bg-surface-2 motion-reduce:animate-none" />
      ) : (
        <DataTable
          columns={columns}
          rows={paged.rows}
          rowKey={(row) => row.venueId}
          emptyText={t('performance.tableEmpty')}
          sort={{
            key: sort.key,
            desc: sort.desc,
            onChange: (key) => {
              const next = SORTABLE_KEYS.find((candidate) => candidate === key);
              if (next === undefined) return;
              setSort((previous) =>
                previous.key === next
                  ? { key: next, desc: !previous.desc }
                  : { key: next, desc: next !== 'name' },
              );
              setPage(1);
            },
          }}
          pagination={{
            page,
            pageCount: paged.pageCount,
            onPageChange: setPage,
            pageLabel: t('table.page', {
              page: Math.min(page, paged.pageCount),
              total: paged.pageCount,
            }),
            prevText: t('table.prev'),
            nextText: t('table.next'),
            prevAriaLabel: t('table.prevPage'),
            nextAriaLabel: t('table.nextPage'),
          }}
          onRowClick={(row) => onPick(row.venueId)}
        />
      )}
    </Card>
  );
}
