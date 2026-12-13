import { PencilSimple, Power } from '@phosphor-icons/react';
import type { StaffMeResponse, VenuePublic } from '@so/contracts';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOutletContext } from 'react-router';
import { cn } from '../../../lib/cn';
import { errorMessageKey } from '../../../lib/error-code';
import { useVenueDetail } from '../../../lib/offer-templates';
import { paginate } from '../../../lib/paginate';
import { useUpdateVenueProfile } from '../../../lib/venue-profile';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { IconButton } from '../../../ui/icon-button';
import { DataTable, type DataTableColumn } from '../../../ui/table';
import { AddVenueDialog } from '../add-venue-dialog';
import type { VenueShellContext } from '../venue-shell';
import { VenueEditDialog } from './venue-edit-dialog';

const PAGE_SIZE = 12;

type VenueListItem = Pick<VenuePublic, 'id' | 'name' | 'type' | 'address' | 'status'>;

const STATUS_PILL: Record<VenuePublic['status'], string> = {
  ACTIVE: 'bg-success-soft text-success-ink',
  ONBOARDING: 'bg-info-soft text-info-ink',
  SUSPENDED: 'bg-warning-soft text-warning-ink',
  TERMINATED: 'bg-danger-soft text-danger-ink',
};

const STATUS_DOT: Record<VenuePublic['status'], string> = {
  ACTIVE: 'bg-success',
  ONBOARDING: 'bg-info',
  SUSPENDED: 'bg-warning',
  TERMINATED: 'bg-danger',
};

/** Dot + name; the dot goes danger while the venue is owner-deactivated. */
function NameCell({ venue }: { venue: VenueListItem }) {
  const detail = useVenueDetail(venue.id);
  const deactivated = detail.data?.deactivated === true;
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span
        aria-hidden="true"
        className={cn(
          'h-[9px] w-[9px] shrink-0 rounded-full',
          deactivated ? 'bg-danger' : STATUS_DOT[venue.status],
        )}
      />
      <span className="truncate text-[15px] font-semibold text-ink">{venue.name}</span>
    </span>
  );
}

/** ONE state at a time: deactivation REPLACES the status pill. */
function StatusCell({ venue }: { venue: VenueListItem }) {
  const { t } = useTranslation('venue');
  const detail = useVenueDetail(venue.id);
  if (detail.data?.deactivated === true) {
    return (
      <span className="inline-flex items-center rounded-full bg-danger-soft px-2.5 py-0.5 text-xs font-bold text-danger-ink">
        {t('lokali.deactivatedBadge')}
      </span>
    );
  }
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold',
        STATUS_PILL[venue.status],
      )}
    >
      {t(`lokali.status.${venue.status}`)}
    </span>
  );
}

function CollectedCell({ venue }: { venue: VenueListItem }) {
  const detail = useVenueDetail(venue.id);
  return (
    <span className="tabular-nums text-ink">
      {detail.data ? detail.data.collectedBagsTotal : ''}
    </span>
  );
}

type RowDialog = 'edit' | 'deactivate' | null;

/**
 * Row actions (icons — the table convention): the owner switch (deactivate
 * behind an explicit billing-rule confirm / one-tap reactivate) + profile
 * edit. Each row reads its own detail — the dialogs need owner-only fields
 * the list shape lacks.
 */
function ActionsCell({
  venue,
  onError,
}: {
  venue: VenueListItem;
  onError: (message: string | null) => void;
}) {
  const { t } = useTranslation('venue');
  const detail = useVenueDetail(venue.id);
  const updateProfile = useUpdateVenueProfile(venue.id);
  const [open, setOpen] = useState<RowDialog>(null);
  const deactivated = detail.data?.deactivated === true;

  const setDeactivated = (next: boolean) =>
    updateProfile.mutate(
      { deactivated: next },
      {
        onSuccess: () => {
          onError(null);
          setOpen(null);
        },
        onError: (cause) => onError(t(errorMessageKey(cause))),
      },
    );

  return (
    <span className="inline-flex justify-end gap-1.5">
      {deactivated ? (
        <IconButton
          label={t('lokali.activate')}
          variant="success"
          disabled={updateProfile.isPending}
          onClick={() => setDeactivated(false)}
        >
          <Power />
        </IconButton>
      ) : (
        <IconButton
          label={t('lokali.deactivate')}
          variant="danger"
          disabled={!detail.data || updateProfile.isPending}
          onClick={() => setOpen('deactivate')}
        >
          <Power />
        </IconButton>
      )}
      <IconButton label={t('lokali.edit')} disabled={!detail.data} onClick={() => setOpen('edit')}>
        <PencilSimple />
      </IconButton>

      {open === 'edit' && detail.data ? (
        <VenueEditDialog detail={detail.data} onClose={() => setOpen(null)} />
      ) : null}

      {open === 'deactivate' ? (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next) setOpen(null);
          }}
          title={t('lokali.deactivateTitle', { venue: venue.name })}
        >
          <p className="mt-3 text-sm text-muted">{t('lokali.deactivateBody')}</p>
          <p className="mt-2 text-sm text-muted">{t('lokali.deactivateBilling')}</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => setOpen(null)}
              disabled={updateProfile.isPending}
            >
              {t('dialog.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={updateProfile.isPending}
              onClick={() => setDeactivated(true)}
            >
              {t('lokali.deactivateConfirm')}
            </Button>
          </div>
        </Dialog>
      ) : null}
    </span>
  );
}

/** "Lokali": every venue in THE shared table + profile editing, OWNER+. */
export function LocationsSection({ venues, me }: { venues: VenueListItem[]; me: StaffMeResponse }) {
  const { t } = useTranslation('venue');
  const [adding, setAdding] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<'name' | 'address'>('name');
  const [desc, setDesc] = useState(false);
  const [page, setPage] = useState(1);

  const toggleSort = (key: string) => {
    setPage(1);
    if (key === sortKey) {
      setDesc((previous) => !previous);
      return;
    }
    setSortKey(key as 'name' | 'address');
    setDesc(false);
  };

  const sorted = useMemo(() => {
    const copy = [...venues].sort((a, b) => a[sortKey].localeCompare(b[sortKey], 'sr'));
    return desc ? copy.reverse() : copy;
  }, [venues, sortKey, desc]);
  const { rows, pageCount } = paginate(sorted, page, PAGE_SIZE);

  const columns: DataTableColumn<VenueListItem>[] = [
    {
      key: 'name',
      label: t('lokali.col.venue'),
      sortable: true,
      render: (venue) => <NameCell venue={venue} />,
    },
    {
      key: 'status',
      label: t('lokali.col.status'),
      render: (venue) => <StatusCell venue={venue} />,
    },
    {
      key: 'address',
      label: t('lokali.col.address'),
      sortable: true,
      cellClassName: 'text-muted',
      render: (venue) => (
        <span>
          {venue.address}
          {' · '}
          {t(`dialog.venueTypes.${venue.type}`)}
        </span>
      ),
    },
    {
      key: 'collected',
      label: t('lokali.col.collected'),
      align: 'right',
      render: (venue) => <CollectedCell venue={venue} />,
    },
    {
      key: 'actions',
      label: t('lokali.col.actions'),
      align: 'right',
      render: (venue) => <ActionsCell venue={venue} onError={setError} />,
    },
  ];

  return (
    <div className="space-y-[18px]">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[32px] font-semibold tracking-[-0.02em] text-ink">
            {t('lokali.title')}
          </h1>
          <p className="mt-1 text-[15px] text-muted">
            {t('lokali.subtitle', { count: venues.length })}
          </p>
        </div>
        {me.role === 'CHAIN_OWNER' ? (
          <Button variant="primary" size="sm" onClick={() => setAdding(true)}>
            {t('overview.actions.addVenue')}
          </Button>
        ) : null}
      </header>

      {flash ? (
        <p
          role="status"
          className="rounded-md bg-success-soft px-3 py-2 text-sm font-medium text-success-ink"
        >
          {flash}
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-ink">
          {error}
        </p>
      ) : null}

      <section className="zc overflow-hidden rounded-[20px] border border-border bg-surface">
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(venue) => venue.id}
          emptyText={t('lokali.empty')}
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
      </section>

      {adding ? (
        <AddVenueDialog
          firstVenueId={venues[0]?.id ?? null}
          onClose={() => setAdding(false)}
          onDone={() => setFlash(t('dialog.venueCreated'))}
        />
      ) : null}
    </div>
  );
}

/** Route wrapper: pulls venues + identity from the shell outlet context. */
export function LocationsRoute() {
  const context = useOutletContext<VenueShellContext>();
  if (context.me === undefined) return null;
  return <LocationsSection venues={context.venues} me={context.me} />;
}
