import type { AdminBuyerListItem } from '@so/contracts';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import {
  BUYER_SEARCH_MIN,
  useAdminBuyerList,
  type AdminBuyerStatusFilter,
} from '../../lib/admin-buyers';
import { ADMIN_LIST_PAGE_SIZE } from '../../lib/admin-shared';
import { cn } from '../../lib/cn';
import { EM_DASH, formatDate, formatNumber } from '../../lib/format';
import { Badge } from '../../ui/badge';
import { DataTable, type DataTableColumn } from '../../ui/table';
import { SearchIcon } from './icons';
import { PageHeading } from './page-heading';

export function BuyerStatusPill({ status }: { status: 'ACTIVE' | 'BANNED' }) {
  const { t } = useTranslation('admin');
  return (
    <Badge
      tone={status === 'ACTIVE' ? 'success' : 'danger'}
      className="py-[3px] font-semibold tracking-normal"
    >
      {t(`buyerStatus.${status}`)}
    </Badge>
  );
}

function FilterPill({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-[7px] rounded-full px-3.5 py-2 text-[13.5px]',
        active
          ? 'bg-primary-strong font-bold text-on-primary'
          : 'border border-border bg-surface font-semibold text-muted',
      )}
    >
      {label}
      <span className={cn('tabular-nums', active && 'opacity-80')}>{count}</span>
    </button>
  );
}

/**
 * The 360×38 per-page search (venues-page pattern), debounced 300ms into the
 * URL. Kupci twist: a 1–2 char needle never commits — the server accepts an
 * EMPTY q (browse) or a useful one, nothing in between leaves the client.
 */
function SearchBox({
  value,
  placeholder,
  onCommit,
}: {
  value: string;
  placeholder: string;
  onCommit: (next: string) => void;
}) {
  const [text, setText] = useState(value);
  // Adjust-state-during-render (react.dev pattern): when the URL param changes
  // from outside (back button, tab switch), the input follows it.
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setText(value);
  }
  useEffect(() => {
    if (text === value) return undefined;
    const timer = setTimeout(() => {
      const next = text.trim();
      if (next.length > 0 && next.length < BUYER_SEARCH_MIN) return;
      onCommit(next);
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [text, value, onCommit]);
  return (
    <label className="flex h-[38px] w-[360px] max-w-full items-center gap-[9px] rounded-[11px] border border-border bg-bg px-3 text-muted">
      <SearchIcon />
      <input
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-muted"
      />
    </label>
  );
}

function parsePage(raw: string | null): number {
  const parsed = Number(raw ?? '1');
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function parseStatus(raw: string | null): AdminBuyerStatusFilter | null {
  return raw === 'ACTIVE' || raw === 'BANNED' ? raw : null;
}

function parseSort(raw: string | null): 'memberSince' | 'savedMeals' | 'name' {
  return raw === 'savedMeals' || raw === 'name' ? raw : 'memberSince';
}

/**
 * „Kupci" as a browsable table (supersedes the search-first
 * page). The server owns filtering/sort/pagination; every
 * control lives in the URL (q/status/sort/desc/page) so refresh/back keep the
 * view and the profile back-link can restore it. A row click opens
 * /admin/buyers/:id with the list params carried in the query string.
 */
export function AdminBuyersPage() {
  const { t, i18n } = useTranslation('admin');
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const q = searchParams.get('q') ?? '';
  const status = parseStatus(searchParams.get('status'));
  const sort = parseSort(searchParams.get('sort'));
  // Default desc: the default sort is memberSince, newest members first.
  const desc = searchParams.get('desc') !== 'false';
  const page = parsePage(searchParams.get('page'));

  const list = useAdminBuyerList({ q, status, sort, desc, page });

  const update = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams);
      for (const [key, value] of Object.entries(patch)) {
        if (value === null) next.delete(key);
        else next.set(key, value);
      }
      setSearchParams(next);
    },
    [searchParams, setSearchParams],
  );

  const commitSearch = useCallback(
    (next: string) => {
      update({ q: next.length > 0 ? next : null, page: null });
    },
    [update],
  );

  const statusCounts = list.data?.statusCounts;
  const baseTotal = statusCounts ? statusCounts.ACTIVE + statusCounts.BANNED : null;
  const subtitle = baseTotal === null ? undefined : t('buyers.subtitle', { count: baseTotal });

  const columns: DataTableColumn<AdminBuyerListItem>[] = [
    {
      key: 'name',
      label: t('buyers.colBuyer'),
      sortable: true,
      render: (row) => (
        <div className="min-w-0">
          <div className="font-semibold text-ink">{row.name}</div>
          <div className="mt-px text-[12.5px] text-muted">{row.email}</div>
        </div>
      ),
    },
    {
      key: 'phone',
      label: t('buyers.colPhone'),
      render: (row) => (
        <span className="font-mono text-[12.5px] text-muted">{row.phoneMasked}</span>
      ),
    },
    {
      key: 'status',
      label: t('buyers.colStatus'),
      render: (row) => (
        <BuyerStatusPill status={row.effectiveStatus === 'BANNED' ? 'BANNED' : 'ACTIVE'} />
      ),
    },
    {
      key: 'memberSince',
      label: t('buyers.colMemberSince'),
      sortable: true,
      cellClassName: 'tabular-nums',
      render: (row) => formatDate(row.memberSince, i18n.language),
    },
    {
      key: 'savedMeals',
      label: t('buyers.colSavedMeals'),
      sortable: true,
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) => formatNumber(row.savedMealsCount, i18n.language),
    },
    {
      key: 'strikes',
      label: t('buyers.colStrikes'),
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) =>
        row.activeStrikes === 0 ? (
          <span className="text-muted">{EM_DASH}</span>
        ) : (
          formatNumber(row.activeStrikes, i18n.language)
        ),
    },
  ];

  const data = list.data;
  let body;
  if (list.isPending) {
    body = <p className="text-muted">{t('shell.loading')}</p>;
  } else if (list.isError || !data) {
    body = (
      <p role="alert" className="text-danger-ink">
        {t('buyers.error')}
      </p>
    );
  } else {
    const pageCount = Math.max(1, Math.ceil(data.total / data.pageSize));
    const from = data.total === 0 ? 0 : (data.page - 1) * ADMIN_LIST_PAGE_SIZE + 1;
    const to = Math.min(data.total, data.page * ADMIN_LIST_PAGE_SIZE);
    const rangeLabel = t('buyers.rangeLabel', { from, to, total: data.total });
    body = (
      <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <FilterPill
              active={status === null}
              label={t('buyers.filterAll')}
              count={baseTotal ?? 0}
              onClick={() => {
                update({ status: null, page: null });
              }}
            />
            <FilterPill
              active={status === 'ACTIVE'}
              label={t('buyers.filterActive')}
              count={data.statusCounts.ACTIVE}
              onClick={() => {
                update({ status: 'ACTIVE', page: null });
              }}
            />
            <FilterPill
              active={status === 'BANNED'}
              label={t('buyers.filterBanned')}
              count={data.statusCounts.BANNED}
              onClick={() => {
                update({ status: 'BANNED', page: null });
              }}
            />
          </div>
          <SearchBox
            value={q}
            placeholder={t('buyers.searchPlaceholder')}
            onCommit={commitSearch}
          />
        </div>
        <section className="overflow-hidden rounded-[20px] border border-border bg-surface">
          <DataTable<AdminBuyerListItem>
            columns={columns}
            rows={data.items}
            rowKey={(row) => row.id}
            emptyText={t('buyers.empty')}
            cellPadding="px-[22px] py-[13px]"
            headerCellPadding="px-[22px] py-[11px]"
            headerRowClassName="border-y border-border text-[10px]"
            onRowClick={(row) => {
              // The list params ride along so the profile breadcrumb restores
              // the exact list view (invoice-statement precedent).
              const qs = searchParams.toString();
              void navigate(`/admin/buyers/${row.id}${qs.length > 0 ? `?${qs}` : ''}`);
            }}
            sort={{
              key: sort,
              desc,
              onChange: (key) => {
                const nextDesc = sort === key ? !desc : false;
                update({ sort: key, desc: String(nextDesc), page: null });
              },
            }}
            pagination={{
              variant: 'numbered',
              page: data.page,
              pageCount,
              onPageChange: (next) => {
                update({ page: String(next) });
              },
              rangeLabel,
              pageLabel: rangeLabel,
              prevText: t('buyers.prevAria'),
              nextText: t('buyers.nextAria'),
              prevAriaLabel: t('buyers.prevAria'),
              nextAriaLabel: t('buyers.nextAria'),
            }}
          />
        </section>
      </>
    );
  }

  return (
    <>
      <PageHeading title={t('pages.buyers')} subtitle={subtitle} />
      {body}
    </>
  );
}
