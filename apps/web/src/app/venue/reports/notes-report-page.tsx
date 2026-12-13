import { PencilSimple, Plus, X } from '@phosphor-icons/react';
import type { VenueNoteResponse } from '@so/contracts';
import { belgradeDateISO } from '@so/contracts';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOutletContext } from 'react-router';
import { formatDate, formatDateTime } from '../../../lib/format';
import { useNotesReport, type NotesReportQuery } from '../../../lib/notes';
import { Button } from '../../../ui/button';
import { DateRangePicker } from '../../../ui/date-range-picker';
import { IconButton } from '../../../ui/icon-button';
import { Input } from '../../../ui/input';
import { SelectMenu } from '../../../ui/select-menu';
import { DataTable, type DataTableColumn } from '../../../ui/table';
import { DeleteNoteDialog } from '../notes/delete-note-dialog';
import { NoteDialog } from '../notes/note-dialog';
import type { VenueShellContext } from '../venue-shell';

const PAGE_SIZE = 12;

type ReportVenue = { readonly id: string; readonly name: string };
type SortKey = NotesReportQuery['sort'];
type OpenDialog = { kind: 'create' } | { kind: 'edit' | 'delete'; note: VenueNoteResponse } | null;

/** "Napomene — istorija": the full chain/venue notes history as a real report —
 *  server-side filtering (two date ranges + search + venue), sorting and paging,
 *  a „Kreirano" column, plus new-note and per-row edit/delete actions. OWNER+ only. */
export function NotesReportSection({ venues }: { venues: ReportVenue[] }) {
  const { t, i18n } = useTranslation('venue');
  // Nothing is created in the future — the „Kreirano" range caps at today.
  const today = belgradeDateISO(new Date());
  const [search, setSearch] = useState('');
  // Radix Select forbids empty-string values — 'ALL' is the no-filter sentinel.
  const [venueFilter, setVenueFilter] = useState('ALL');
  const [noteFrom, setNoteFrom] = useState('');
  const [noteTo, setNoteTo] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('noteDate');
  const [desc, setDesc] = useState(true);
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const searchId = useId();

  // Every filter change resets to page 1 — a stale offset would show an empty
  // page against a freshly-narrowed result set.
  const onFilter =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };

  const query: NotesReportQuery = {
    search: search.trim() || undefined,
    venueId: venueFilter === 'ALL' ? undefined : venueFilter,
    from: noteFrom || undefined,
    to: noteTo || undefined,
    createdFrom: createdFrom || undefined,
    createdTo: createdTo || undefined,
    sort: sortKey,
    dir: desc ? 'desc' : 'asc',
    page,
    pageSize: PAGE_SIZE,
  };
  const q = useNotesReport(query);
  const items = q.data?.items ?? [];
  const total = q.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters =
    search.trim() !== '' ||
    venueFilter !== 'ALL' ||
    noteFrom !== '' ||
    noteTo !== '' ||
    createdFrom !== '' ||
    createdTo !== '';

  const toggleSort = (key: string) => {
    setPage(1);
    if (key === sortKey) {
      setDesc((previous) => !previous);
      return;
    }
    setSortKey(key as SortKey);
    setDesc(false);
  };

  const columns: DataTableColumn<VenueNoteResponse>[] = [
    {
      key: 'noteDate',
      label: t('napomene.col.date'),
      sortable: true,
      render: (note) => formatDate(new Date(`${note.noteDate}T00:00:00`), i18n.language),
    },
    {
      key: 'body',
      label: t('napomene.col.body'),
      render: (note) => (
        <span className="line-clamp-2 max-w-[42ch]" title={note.body}>
          {note.body}
        </span>
      ),
    },
    {
      key: 'author',
      label: t('napomene.col.author'),
      sortable: true,
      cellClassName: 'text-muted',
      render: (note) => note.author.name,
    },
    {
      key: 'venues',
      label: t('napomene.col.venues'),
      cellClassName: 'text-muted',
      render: (note) => note.venues.map((venue) => venue.name).join(', '),
    },
    {
      key: 'createdAt',
      label: t('napomene.col.created'),
      sortable: true,
      cellClassName: 'tabular-nums',
      render: (note) => formatDateTime(new Date(note.createdAt), i18n.language),
    },
    {
      key: 'actions',
      label: t('napomene.col.actions'),
      align: 'right',
      render: (note) =>
        note.canEdit || note.canDelete ? (
          <span className="inline-flex justify-end gap-1.5">
            {note.canEdit ? (
              <IconButton
                label={t('napomene.edit')}
                onClick={() => setDialog({ kind: 'edit', note })}
              >
                <PencilSimple size={16} />
              </IconButton>
            ) : null}
            {note.canDelete ? (
              <IconButton
                label={t('napomene.delete')}
                variant="danger"
                onClick={() => setDialog({ kind: 'delete', note })}
              >
                <X size={16} />
              </IconButton>
            ) : null}
          </span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-[18px]">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[32px] font-semibold tracking-[-0.02em] text-ink">
            {t('napomene.reportTitle')}
          </h1>
          <p className="mt-1 text-[15px] text-muted">
            {t('napomene.reportSubtitle', { count: total })}
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setDialog({ kind: 'create' })}>
          <Plus size={16} aria-hidden="true" />
          {t('napomene.add')}
        </Button>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={searchId} className="sr-only">
          {t('napomene.searchLabel')}
        </label>
        <Input
          id={searchId}
          type="search"
          value={search}
          onChange={(event) => onFilter(setSearch)(event.target.value)}
          placeholder={t('napomene.searchPlaceholder')}
          className="h-10 w-full min-w-44 flex-1 sm:max-w-64"
        />
        <SelectMenu
          value={venueFilter}
          onValueChange={onFilter(setVenueFilter)}
          ariaLabel={t('zaposleni.filterVenueLabel')}
          className="h-10 min-w-44"
          options={[
            { value: 'ALL', label: t('zaposleni.filterVenueAll') },
            ...venues.map((venue) => ({ value: venue.id, label: venue.name })),
          ]}
        />
        <DateRangePicker
          from={noteFrom}
          to={noteTo}
          onChange={({ from, to }) => {
            setNoteFrom(from);
            setNoteTo(to);
            setPage(1);
          }}
          ariaLabel={t('napomene.filterNoteDate')}
          placeholder={t('napomene.filterNoteDate')}
          clearLabel={`${t('napomene.filterClear')} — ${t('napomene.filterNoteDate')}`}
        />
        <DateRangePicker
          from={createdFrom}
          to={createdTo}
          max={today}
          onChange={({ from, to }) => {
            setCreatedFrom(from);
            setCreatedTo(to);
            setPage(1);
          }}
          ariaLabel={t('napomene.filterCreatedRange')}
          placeholder={t('napomene.filterCreated')}
          clearLabel={`${t('napomene.filterClear')} — ${t('napomene.filterCreated')}`}
        />
      </div>

      <section className="zc overflow-hidden rounded-[20px] border border-border bg-surface">
        {q.isError ? (
          <p role="alert" className="px-5 py-6 text-sm text-danger-ink">
            {t('errors.loadFailed')}
          </p>
        ) : q.isPending ? (
          <div className="px-5 py-6" aria-hidden="true" />
        ) : (
          <DataTable
            columns={columns}
            rows={items}
            rowKey={(note) => note.id}
            emptyText={hasFilters ? t('zaposleni.noMatch') : t('napomene.reportEmpty')}
            sort={{ key: sortKey, desc, onChange: toggleSort }}
            pagination={{
              page,
              pageCount,
              onPageChange: setPage,
              pageLabel: t('table.page', { page: Math.min(page, pageCount), total: pageCount }),
              prevText: t('table.prev'),
              nextText: t('table.next'),
              prevAriaLabel: t('table.prevPage'),
              nextAriaLabel: t('table.nextPage'),
            }}
          />
        )}
      </section>

      {dialog?.kind === 'create' || dialog?.kind === 'edit' ? (
        <NoteDialog
          note={dialog.kind === 'edit' ? dialog.note : null}
          venues={venues}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <DeleteNoteDialog note={dialog.note} onClose={() => setDialog(null)} />
      ) : null}
    </div>
  );
}

/** Route wrapper: venues from the shell outlet context. */
export function NotesReportRoute() {
  const context = useOutletContext<VenueShellContext>();
  if (context.me === undefined) return null;
  return <NotesReportSection venues={context.venues} />;
}
