import type { AdminStaffItem } from '@so/contracts';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import {
  STAFF_SEARCH_MIN,
  useAdminStaffList,
  useInviteAdminStaff,
  useOffboardStaff,
  useResendStaffInvite,
} from '../../lib/admin-staff';
import { ApiError } from '../../lib/api-client';
import { cn } from '../../lib/cn';
import { formatDate } from '../../lib/format';
import { Dialog } from '../../ui/dialog';
import { DataTable, type DataTableColumn } from '../../ui/table';
import { CircleXIcon, InfoIcon, MailIcon, SearchIcon } from './icons';
import { PageHeading } from './page-heading';

/** Loose client-side email shape — the contract (z.email) stays the validator. */
const EMAIL_SHAPE = /^\S+@\S+\.\S+$/;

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
 * URL. Buyers twist kept: a 1–2 char needle never commits — the server gets an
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
      if (next.length > 0 && next.length < STAFF_SEARCH_MIN) return;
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

/** Clamped to the contract's max so a hand-edited URL degrades to page 1, not a 400. */
function parsePage(raw: string | null): number {
  const parsed = Number(raw ?? '1');
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 100_000 ? parsed : 1;
}

function parseInvite(raw: string | null): 'active' | 'pending' | null {
  return raw === 'active' || raw === 'pending' ? raw : null;
}

function parseSort(raw: string | null): 'name' | 'createdAt' {
  return raw === 'createdAt' ? raw : 'name';
}

/** Modal · Ukloni admin nalog (danger; no reason). */
function OffboardDialog({
  target,
  onClose,
}: {
  target: AdminStaffItem | null;
  onClose: () => void;
}) {
  const { t } = useTranslation('admin');
  const offboard = useOffboardStaff();

  const confirm = () => {
    if (!target) return;
    offboard.mutate({ id: target.id }, { onSuccess: onClose });
  };

  return (
    <Dialog
      open={target !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t('staff.removeTitle')}
      titleClassName="text-[21px] font-semibold text-danger-ink"
      overlayClassName="bg-ink/45"
      contentClassName="admin-scope max-w-[508px] rounded-[20px] border-danger px-[26px] py-6 shadow-none"
    >
      {target ? (
        <>
          {/* Pure data (name · email) — no translatable words, so no i18n key. */}
          <p className="mb-4 mt-2 text-sm leading-[1.55] text-muted">
            {`${target.name} · ${target.email}`}
          </p>
          <div className="flex flex-col gap-[9px] rounded-[14px] border border-danger bg-danger-soft px-4 py-3.5 text-[13.5px] text-danger-ink">
            <div className="flex gap-[9px]">
              <span>•</span>
              <span>{t('staff.removeRow1')}</span>
            </div>
            <div className="flex gap-[9px]">
              <span>•</span>
              <span>{t('staff.removeRow2')}</span>
            </div>
          </div>
          {offboard.isError ? (
            <p role="alert" className="mt-3 text-sm text-danger-ink">
              {t('staff.actionError')}
            </p>
          ) : null}
          <div className="mt-5 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-border-strong px-4 py-[11px] text-sm font-semibold text-muted"
            >
              {t('staff.cancel')}
            </button>
            <button
              type="button"
              disabled={offboard.isPending}
              onClick={confirm}
              className="rounded-xl bg-danger px-[18px] py-[11px] text-sm font-bold text-white disabled:opacity-50"
            >
              {t('staff.removeConfirm')}
            </button>
          </div>
        </>
      ) : null}
    </Dialog>
  );
}

/** „Dodaj admina" card — invite-only growth. */
function AddAdminCard() {
  const { t } = useTranslation('admin');
  const invite = useInviteAdminStaff();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [invalid, setInvalid] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (trimmedName.length === 0 || !EMAIL_SHAPE.test(trimmedEmail)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    invite.mutate(
      { name: trimmedName, email: trimmedEmail },
      {
        onSuccess: () => {
          setName('');
          setEmail('');
        },
      },
    );
  };

  const errorText = invite.isError
    ? invite.error instanceof ApiError && invite.error.code === 'ONBOARDING_EMAIL_TAKEN'
      ? t('staff.errEmailTaken')
      : t('staff.addError')
    : null;

  return (
    <section className="rounded-[20px] border border-border bg-surface px-[22px] py-5">
      <h2 className="font-display text-lg font-semibold text-ink">{t('staff.addTitle')}</h2>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-3.5">
        <div className="flex flex-col gap-[7px]">
          <label htmlFor="staff-name" className="text-[13px] font-semibold text-muted">
            {t('staff.nameLabel')}
          </label>
          <input
            id="staff-name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
            placeholder={t('staff.namePlaceholder')}
            className="h-[42px] rounded-xl border border-border-strong bg-surface px-[13px] font-sans text-[14.5px] text-ink placeholder:text-muted"
          />
        </div>
        <div className="flex flex-col gap-[7px]">
          <label htmlFor="staff-email" className="text-[13px] font-semibold text-muted">
            {t('staff.emailLabel')}
          </label>
          <input
            id="staff-email"
            type="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
            placeholder={t('staff.emailPlaceholder')}
            className="h-[42px] rounded-xl border border-border-strong bg-surface px-[13px] font-sans text-[14.5px] text-ink placeholder:text-muted"
          />
        </div>
        <div className="flex items-start gap-2 text-[12.5px] leading-normal text-muted">
          <InfoIcon size={14} className="mt-0.5 flex-none" />
          <span>{t('staff.addInfo')}</span>
        </div>
        {invalid ? (
          <p role="alert" className="text-[13px] text-danger-ink">
            {t('staff.addValidation')}
          </p>
        ) : null}
        {errorText ? (
          <p role="alert" className="text-[13px] text-danger-ink">
            {errorText}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={invite.isPending}
          className="mt-1 flex items-center justify-center rounded-xl bg-primary-strong px-4 py-3 text-sm font-bold text-on-primary disabled:opacity-50"
        >
          {t('staff.addSubmit')}
        </button>
      </form>
    </section>
  );
}

/**
 * „Zaposleni": the platform team. Flat — no
 * roles or permissions among admins; growth goes through the email invite, and
 * offboard is a soft delete the API self-guards (never your own row).
 * The server owns filtering/sort/pagination; every control lives in
 * the URL (q/invite/sort/desc/page) so refresh/back keep the exact view —
 * full consistency with the venues/buyers/invoices desks.
 */
export function AdminStaffPage() {
  const { t, i18n } = useTranslation('admin');
  const [searchParams, setSearchParams] = useSearchParams();

  const q = searchParams.get('q') ?? '';
  const invite = parseInvite(searchParams.get('invite'));
  const sort = parseSort(searchParams.get('sort'));
  // Default asc: the default sort is name, A→Z.
  const desc = searchParams.get('desc') === 'true';
  const page = parsePage(searchParams.get('page'));

  const staff = useAdminStaffList({ q, invite, sort, desc, page });
  const resend = useResendStaffInvite();
  const [offboardTarget, setOffboardTarget] = useState<AdminStaffItem | null>(null);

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

  // Subtitle reads the q-scoped pill counts, never the invite-filtered page.
  const inviteCounts = staff.data?.inviteCounts;
  const accountsTotal = inviteCounts ? inviteCounts.active + inviteCounts.pending : null;
  const subtitle =
    inviteCounts && accountsTotal !== null
      ? [
          t('staff.subtitleAccounts', { count: accountsTotal }),
          ...(inviteCounts.pending > 0
            ? [t('staff.subtitleInvites', { count: inviteCounts.pending })]
            : []),
        ].join(' · ')
      : undefined;

  const columns: DataTableColumn<AdminStaffItem>[] = [
    {
      key: 'name',
      label: t('staff.colName'),
      sortable: true,
      render: (row) => (
        <span className="flex items-center gap-[9px]">
          <span className="font-semibold text-ink">{row.name}</span>
          {row.isSelf ? (
            <span className="rounded-md bg-tint px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-tint-ink">
              {t('staff.youChip')}
            </span>
          ) : null}
          {row.invitePending ? (
            <span className="inline-flex rounded-full bg-accent-soft px-[9px] py-0.5 text-[11.5px] font-semibold tracking-normal text-accent-ink">
              {t('staff.invitedChip')}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      key: 'email',
      label: t('staff.colEmail'),
      render: (row) => <span className="text-muted">{row.email}</span>,
    },
    {
      key: 'createdAt',
      label: t('staff.colAdded'),
      sortable: true,
      cellClassName: 'tabular-nums',
      render: (row) => formatDate(row.createdAt, i18n.language),
    },
    {
      key: 'action',
      label: t('staff.colAction'),
      align: 'right',
      render: (row) =>
        row.isSelf ? (
          <span className="flex justify-end text-muted">—</span>
        ) : (
          <span className="flex justify-end gap-1.5">
            {row.invitePending ? (
              <button
                type="button"
                title={t('staff.resendAction')}
                aria-label={t('staff.resendAction')}
                disabled={resend.isPending}
                onClick={() => {
                  resend.mutate({ id: row.id });
                }}
                className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-border bg-surface text-muted disabled:opacity-50"
              >
                <MailIcon />
              </button>
            ) : null}
            <button
              type="button"
              title={t('staff.removeAction')}
              aria-label={t('staff.removeAction')}
              onClick={() => {
                setOffboardTarget(row);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-border bg-surface text-danger-ink"
            >
              <CircleXIcon />
            </button>
          </span>
        ),
    },
  ];

  const data = staff.data;
  let body;
  if (staff.isPending) {
    body = <p className="text-muted">{t('shell.loading')}</p>;
  } else if (staff.isError || !data) {
    body = (
      <p role="alert" className="text-danger-ink">
        {t('staff.listError')}
      </p>
    );
  } else {
    const pageCount = Math.max(1, Math.ceil(data.total / data.pageSize));
    // The envelope's own pageSize — one source with pageCount (never the constant).
    const from = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
    const to = Math.min(data.total, data.page * data.pageSize);
    const rangeLabel = t('staff.rangeLabel', { from, to, total: data.total });
    body = (
      <div className="grid grid-cols-1 items-start gap-[18px] xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex min-w-0 flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <FilterPill
                active={invite === null}
                label={t('staff.filterAll')}
                count={accountsTotal ?? 0}
                onClick={() => {
                  update({ invite: null, page: null });
                }}
              />
              <FilterPill
                active={invite === 'active'}
                label={t('staff.filterActive')}
                count={data.inviteCounts.active}
                onClick={() => {
                  update({ invite: 'active', page: null });
                }}
              />
              <FilterPill
                active={invite === 'pending'}
                label={t('staff.filterInvites')}
                count={data.inviteCounts.pending}
                onClick={() => {
                  update({ invite: 'pending', page: null });
                }}
              />
            </div>
            <SearchBox
              value={q}
              placeholder={t('staff.searchPlaceholder')}
              onCommit={commitSearch}
            />
          </div>
          <section className="overflow-hidden rounded-[20px] border border-border bg-surface">
            <DataTable<AdminStaffItem>
              columns={columns}
              rows={data.items}
              rowKey={(row) => row.id}
              emptyText={t('staff.empty')}
              cellPadding="px-[22px] py-[13px]"
              headerCellPadding="px-[22px] py-[11px]"
              headerRowClassName="border-b border-border text-[10px]"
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
                prevText: t('staff.prevAria'),
                nextText: t('staff.nextAria'),
                prevAriaLabel: t('staff.prevAria'),
                nextAriaLabel: t('staff.nextAria'),
              }}
            />
          </section>
          {resend.isSuccess ? (
            <p className="px-1 text-[12.5px] text-muted">{t('staff.inviteSent')}</p>
          ) : null}
          {resend.isError ? (
            <p role="alert" className="px-1 text-[12.5px] text-danger-ink">
              {t('staff.actionError')}
            </p>
          ) : null}
        </div>
        <AddAdminCard />
      </div>
    );
  }

  return (
    <>
      <PageHeading title={t('pages.staff')} subtitle={subtitle} />
      {body}
      <OffboardDialog
        target={offboardTarget}
        onClose={() => {
          setOffboardTarget(null);
        }}
      />
    </>
  );
}
