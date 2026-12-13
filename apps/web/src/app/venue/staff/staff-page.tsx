import { PencilSimple, Trash, UserMinus } from '@phosphor-icons/react';
import type { StaffListItem, StaffMeResponse, StaffRole, VenueResponse } from '@so/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOutletContext } from 'react-router';
import { paginate } from '../../../lib/paginate';
import { roleLabelKey } from '../../../lib/role-label';
import {
  STAFF_LIST_KEY,
  uploadStaffAvatar,
  useDeleteStaff,
  useOffboardStaff,
  useStaffList,
  useUpdateStaff,
} from '../../../lib/staff';
import { AvatarChip } from '../../../ui/avatar-chip';
import { Button } from '../../../ui/button';
import { Combobox } from '../../../ui/combobox';
import { Dialog } from '../../../ui/dialog';
import { Field } from '../../../ui/field';
import { IconButton } from '../../../ui/icon-button';
import { Input } from '../../../ui/input';
import { MultiCombobox } from '../../../ui/multi-combobox';
import { SelectMenu } from '../../../ui/select-menu';
import { DataTable, type DataTableColumn } from '../../../ui/table';
import { AddStaffDialog } from '../add-staff-dialog';
import { AvatarField } from '../avatar-field';
import { DialogFooter, ErrorNote } from '../dialog-parts';
import type { VenueShellContext } from '../venue-shell';
import { filterStaff, sortStaff, type StaffSortKey } from './staff-logic';

const PAGE_SIZE = 12;

/** All the section needs from a venue — the shell's full rows narrow to this. */
type StaffVenue = Pick<VenueResponse, 'id' | 'name'>;

/**
 * The target's assignments split by the actor's authority: `venues` is the
 * shell's already-scoped list, so "my venues" = exactly that prop. The API
 * decides whether the row is manageable at all and re-checks every write.
 */
function splitByAuthority(item: StaffListItem, myVenues: StaffVenue[]) {
  const mine = new Set(myVenues.map((venue) => venue.id));
  return {
    editable: item.venues.filter((venue) => mine.has(venue.id)),
    foreign: item.venues.filter((venue) => !mine.has(venue.id)),
  };
}

/**
 * Edit a staff account: name + assignments over the actor's venues (a
 * searchable multi-select); foreign assignments are shown read-only. Sends
 * ONLY what changed — an untouched form saves as a no-op close.
 */
function EditStaffDialog({
  item,
  venues,
  isSelf,
  onClose,
  onDone,
}: {
  item: StaffListItem;
  venues: StaffVenue[];
  /** Own profile: name + photo are editable, assignments are read-only. */
  isSelf: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation('venue');
  const update = useUpdateStaff(item.id);
  const { editable, foreign } = splitByAuthority(item, venues);
  const [name, setName] = useState(item.name);
  const [selected, setSelected] = useState<string[]>(editable.map((venue) => venue.id));
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarRemoved, setAvatarRemoved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const ids = { name: useId(), venues: useId(), avatar: useId() };

  // Deterministic order (the shell's venue order) — the API treats it as a set.
  const venueIds = venues.filter((venue) => selected.includes(venue.id)).map((venue) => venue.id);
  const initialIds = editable.map((venue) => venue.id);
  const venuesChanged =
    venueIds.length !== initialIds.length || venueIds.some((id) => !initialIds.includes(id));
  const trimmedName = name.trim();
  const nameChanged = trimmedName.length > 0 && trimmedName !== item.name;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isSelf && venueIds.length === 0) return;
    setUploadError(null);

    // The photo is part of THIS form: the upload happens inside the same
    // submit, then the verified key rides along in the PATCH.
    let avatarKey: string | null | undefined;
    if (avatarFile) {
      setUploading(true);
      try {
        avatarKey = await uploadStaffAvatar(item.id, avatarFile);
      } catch (cause) {
        setUploadError(cause);
        return;
      } finally {
        setUploading(false);
      }
    } else if (avatarRemoved && item.avatarUrl !== null) {
      avatarKey = null;
    }

    const sendVenues = !isSelf && venuesChanged;
    if (!nameChanged && !sendVenues && avatarKey === undefined) {
      onClose();
      return;
    }
    update.mutate(
      {
        ...(nameChanged ? { name: trimmedName } : {}),
        ...(sendVenues ? { venueIds } : {}),
        ...(avatarKey !== undefined ? { avatarKey } : {}),
      },
      {
        onSuccess: () => {
          onDone();
          onClose();
        },
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('zaposleni.editTitle', { name: item.name })}
    >
      <form onSubmit={(event) => void submit(event)} className="mt-4 space-y-3">
        <Field
          id={ids.name}
          label={t('dialog.staffName')}
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
        />

        <AvatarField
          id={ids.avatar}
          personName={item.name}
          currentUrl={item.avatarUrl}
          file={avatarFile}
          removed={avatarRemoved}
          label={t('zaposleni.avatar.label')}
          note={t('zaposleni.avatar.note')}
          chooseLabel={t('zaposleni.avatar.choose')}
          removeLabel={t('zaposleni.avatar.remove')}
          onPick={(file) => {
            setAvatarFile(file);
            setAvatarRemoved(false);
          }}
          onRemove={() => {
            setAvatarFile(null);
            setAvatarRemoved(true);
          }}
        />

        {isSelf ? (
          item.role === 'VENUE_OWNER' || item.role === 'VENUE_STAFF' ? (
            <p className="text-sm text-muted">{t('zaposleni.selfVenuesHint')}</p>
          ) : null
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={ids.venues} className="text-sm font-medium text-ink">
                {t('zaposleni.venuesLabel')}
              </label>
              <MultiCombobox
                id={ids.venues}
                values={selected}
                onValuesChange={setSelected}
                options={venues.map((venue) => ({ value: venue.id, label: venue.name }))}
                ariaLabel={t('zaposleni.venuesLabel')}
                placeholder={t('zaposleni.venuesPlaceholder')}
                searchPlaceholder={t('zaposleni.venueSearch')}
                emptyText={t('zaposleni.noResults')}
                selectAllLabel={t('zaposleni.venuesSelectAll')}
              />
            </div>

            {foreign.length > 0 ? (
              <p className="text-sm text-muted">
                {t('zaposleni.alsoWorksAt', {
                  venues: foreign.map((venue) => venue.name).join(', '),
                })}
              </p>
            ) : null}

            {venueIds.length === 0 ? (
              <p className="text-sm text-muted">{t('zaposleni.assignEmptyHint')}</p>
            ) : null}
          </>
        )}

        <ErrorNote error={uploadError ?? update.error} />
        <DialogFooter
          onCancel={onClose}
          submitLabel={t('zaposleni.save')}
          pending={uploading || update.isPending}
          disabled={(!isSelf && venueIds.length === 0) || trimmedName.length === 0}
        />
      </form>
    </Dialog>
  );
}

/** Explicit offboard confirm: what is removed, what survives, account stays. */
function OffboardDialog({
  item,
  venues,
  onClose,
  onDone,
}: {
  item: StaffListItem;
  venues: StaffVenue[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation('venue');
  const offboard = useOffboardStaff(item.id);
  const removeAccount = useDeleteStaff(item.id);
  const { editable, foreign } = splitByAuthority(item, venues);
  const pending = offboard.isPending || removeAccount.isPending;
  // Deleting the ACCOUNT needs authority over EVERY assignment — with foreign
  // venues in play only the chain owner covers them (mirrors the API rule).
  const canDelete = foreign.length === 0;

  const done = (message: 'offboarded' | 'deleted') => ({
    onSuccess: () => {
      onDone(t(`zaposleni.${message}`));
      onClose();
    },
  });

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('zaposleni.offboardTitle', { name: item.name })}
    >
      <p className="mt-3 text-sm text-muted">
        {t('zaposleni.offboardBody', {
          venues: editable.map((venue) => venue.name).join(', '),
        })}
      </p>
      {foreign.length > 0 ? (
        <p className="mt-2 text-sm text-muted">
          {t('zaposleni.offboardForeign', {
            venues: foreign.map((venue) => venue.name).join(', '),
          })}{' '}
          {t('zaposleni.deleteNeedsChainOwner')}
        </p>
      ) : (
        <p className="mt-2 text-sm text-muted">{t('zaposleni.deleteBody')}</p>
      )}
      <ErrorNote error={offboard.error ?? removeAccount.error} />
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          {t('dialog.cancel')}
        </Button>
        <Button
          variant="danger"
          disabled={pending}
          onClick={() => offboard.mutate(undefined, done('offboarded'))}
        >
          {t('zaposleni.offboardOnly')}
        </Button>
        <Button
          variant="danger"
          disabled={pending || !canDelete}
          onClick={() => removeAccount.mutate(undefined, done('deleted'))}
        >
          {t('zaposleni.offboardAndDelete')}
        </Button>
      </div>
    </Dialog>
  );
}

/** Delete a benched ("Bez lokala") account — chain owner only; frees the email. */
function DeleteAccountDialog({
  item,
  onClose,
  onDone,
}: {
  item: StaffListItem;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation('venue');
  const removeAccount = useDeleteStaff(item.id);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('zaposleni.deleteTitle', { name: item.name })}
    >
      <p className="mt-3 text-sm text-muted">{t('zaposleni.deleteBody')}</p>
      <ErrorNote error={removeAccount.error} />
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose} disabled={removeAccount.isPending}>
          {t('dialog.cancel')}
        </Button>
        <Button
          variant="danger"
          disabled={removeAccount.isPending}
          onClick={() =>
            removeAccount.mutate(undefined, {
              onSuccess: () => {
                onDone(t('zaposleni.deleted'));
                onClose();
              },
            })
          }
        >
          {t('zaposleni.delete')}
        </Button>
      </div>
    </Dialog>
  );
}

type OpenDialog =
  | { kind: 'edit' | 'offboard' | 'delete'; item: StaffListItem }
  | { kind: 'add' }
  | null;

/** "Zaposleni": the chain/venue staff as THE shared table, OWNER+ only. */
export function StaffSection({ venues, me }: { venues: StaffVenue[]; me: StaffMeResponse }) {
  const { t } = useTranslation('venue');
  const client = useQueryClient();
  const staff = useStaffList();
  const [open, setOpen] = useState<OpenDialog>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [venueFilter, setVenueFilter] = useState('');
  // Radix Select forbids empty-string values — 'ALL' is the no-filter sentinel.
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [sortKey, setSortKey] = useState<StaffSortKey>('name');
  const [desc, setDesc] = useState(false);
  const [page, setPage] = useState(1);
  const searchId = useId();

  const items = useMemo(() => staff.data ?? [], [staff.data]);
  const filtered = useMemo(
    () =>
      sortStaff(
        filterStaff(items, {
          query,
          venueId: venueFilter === '' ? null : venueFilter,
          role: roleFilter === 'ALL' ? null : (roleFilter as StaffRole),
        }),
        sortKey,
        desc,
      ),
    [items, query, venueFilter, roleFilter, sortKey, desc],
  );
  const { rows, pageCount } = paginate(filtered, page, PAGE_SIZE);
  const hasFilters = query.trim() !== '' || venueFilter !== '' || roleFilter !== 'ALL';

  const toggleSort = (key: string) => {
    setPage(1);
    if (key === sortKey) {
      setDesc((previous) => !previous);
      return;
    }
    setSortKey(key as StaffSortKey);
    setDesc(false);
  };

  const roleLabel = (role: StaffListItem['role']) => t(roleLabelKey(role));

  const columns: DataTableColumn<StaffListItem>[] = [
    {
      key: 'name',
      label: t('zaposleni.col.name'),
      sortable: true,
      render: (item) => (
        <span className="flex items-center gap-3">
          <AvatarChip
            name={item.name}
            url={item.avatarUrl}
            className="h-[34px] w-[34px] rounded-[10px] text-[13px]"
          />
          <span className="font-medium text-ink">
            {item.name}
            {item.id === me.id ? (
              <span className="ml-1.5 text-[13px] font-normal text-muted">
                {t('zaposleni.you')}
              </span>
            ) : null}
          </span>
        </span>
      ),
    },
    {
      key: 'role',
      label: t('zaposleni.col.role'),
      sortable: true,
      render: (item) => (
        <span className="inline-flex items-center whitespace-nowrap rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-bold text-ink">
          {roleLabel(item.role)}
        </span>
      ),
    },
    {
      key: 'email',
      label: t('zaposleni.col.email'),
      sortable: true,
      cellClassName: 'text-muted',
      render: (item) => item.email,
    },
    {
      key: 'venues',
      label: t('zaposleni.col.venues'),
      cellClassName: 'text-muted',
      render: (item) => {
        if (item.role === 'CHAIN_OWNER' || item.role === 'ADMIN') {
          return <span>{t('zaposleni.wholeChain')}</span>;
        }
        if (item.venues.length === 0) {
          return (
            <span className="inline-flex items-center rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-bold text-warning-ink">
              {t('zaposleni.noVenues')}
            </span>
          );
        }
        return <span>{item.venues.map((venue) => venue.name).join(' · ')}</span>;
      },
    },
    {
      key: 'actions',
      label: t('zaposleni.col.actions'),
      align: 'right',
      render: (item) => {
        const manageable = item.manageable;
        const isSelf = item.id === me.id;
        // Icons follow authority: your own profile is editable (name/photo),
        // offboard needs something of MINE to remove, and deleting a benched
        // account is the chain owner's call only.
        if (!manageable && !isSelf) return null;
        const { editable } = splitByAuthority(item, venues);
        const benched = item.venues.length === 0;
        return (
          <span className="inline-flex justify-end gap-1.5">
            {manageable && editable.length > 0 ? (
              <IconButton
                label={t('zaposleni.offboard')}
                variant="danger"
                onClick={() => {
                  setFlash(null);
                  setOpen({ kind: 'offboard', item });
                }}
              >
                <UserMinus />
              </IconButton>
            ) : null}
            {manageable && benched && me.role === 'CHAIN_OWNER' ? (
              <IconButton
                label={t('zaposleni.delete')}
                variant="danger"
                onClick={() => {
                  setFlash(null);
                  setOpen({ kind: 'delete', item });
                }}
              >
                <Trash />
              </IconButton>
            ) : null}
            <IconButton
              label={t('zaposleni.edit')}
              onClick={() => {
                setFlash(null);
                setOpen({ kind: 'edit', item });
              }}
            >
              <PencilSimple />
            </IconButton>
          </span>
        );
      },
    },
  ];

  return (
    <div className="space-y-[18px]">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[32px] font-semibold tracking-[-0.02em] text-ink">
            {t('zaposleni.title')}
          </h1>
          <p className="mt-1 text-[15px] text-muted">
            {t('zaposleni.subtitle', { count: items.length })}
          </p>
          {/* The agreed system in one quiet sentence: chain-wide
              visibility, per-venue authority — so rotations never dead-end. */}
          <p className="mt-1 max-w-2xl text-[13px] text-muted">{t('zaposleni.systemNote')}</p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setFlash(null);
            setOpen({ kind: 'add' });
          }}
        >
          {t('overview.actions.addStaff')}
        </Button>
      </header>

      {flash ? (
        <p
          role="status"
          className="rounded-md bg-success-soft px-3 py-2 text-sm font-medium text-success-ink"
        >
          {flash}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <label htmlFor={searchId} className="sr-only">
          {t('zaposleni.searchLabel')}
        </label>
        <Input
          id={searchId}
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(1);
          }}
          placeholder={t('zaposleni.searchPlaceholder')}
          className="h-10 w-full min-w-44 flex-1 sm:max-w-80"
        />
        <Combobox
          value={venueFilter}
          onValueChange={(value) => {
            setVenueFilter(value);
            setPage(1);
          }}
          options={[
            { value: '', label: t('zaposleni.filterVenueAll') },
            ...venues.map((venue) => ({ value: venue.id, label: venue.name })),
          ]}
          ariaLabel={t('zaposleni.filterVenueLabel')}
          searchPlaceholder={t('zaposleni.venueSearch')}
          emptyText={t('zaposleni.noResults')}
          className="min-w-44"
        />
        <SelectMenu
          value={roleFilter}
          onValueChange={(value) => {
            setRoleFilter(value);
            setPage(1);
          }}
          ariaLabel={t('zaposleni.filterRoleLabel')}
          className="h-10 min-w-36"
          options={[
            { value: 'ALL', label: t('zaposleni.filterRoleAll') },
            ...(['CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF'] as const).map((role) => ({
              value: role,
              label: t(`dialog.roles.${role}`),
            })),
          ]}
        />
      </div>

      <section className="zc overflow-hidden rounded-[20px] border border-border bg-surface">
        {staff.isError ? (
          <p role="alert" className="px-5 py-6 text-sm text-danger-ink">
            {t('errors.loadFailed')}
          </p>
        ) : (
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(item) => item.id}
            emptyText={hasFilters ? t('zaposleni.noMatch') : t('zaposleni.empty')}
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

      {open?.kind === 'edit' ? (
        <EditStaffDialog
          item={open.item}
          venues={venues}
          isSelf={open.item.id === me.id}
          onClose={() => setOpen(null)}
          onDone={() => setFlash(t('zaposleni.updated'))}
        />
      ) : null}
      {open?.kind === 'offboard' ? (
        <OffboardDialog
          item={open.item}
          venues={venues}
          onClose={() => setOpen(null)}
          onDone={setFlash}
        />
      ) : null}
      {open?.kind === 'delete' ? (
        <DeleteAccountDialog item={open.item} onClose={() => setOpen(null)} onDone={setFlash} />
      ) : null}
      {open?.kind === 'add' ? (
        <AddStaffDialog
          actorRole={me.role}
          venues={venues}
          onClose={() => setOpen(null)}
          onDone={() => {
            setFlash(t('dialog.staffCreated'));
            void client.invalidateQueries({ queryKey: STAFF_LIST_KEY });
          }}
        />
      ) : null}
    </div>
  );
}

/** Route wrapper: venues + identity from the shell outlet context. */
export function StaffRoute() {
  const context = useOutletContext<VenueShellContext>();
  if (context.me === undefined) return null;
  return <StaffSection venues={context.venues} me={context.me} />;
}
