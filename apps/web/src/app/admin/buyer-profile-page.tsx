import type { AdminBuyerDetail, ReservationStatus } from '@so/contracts';
import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  useAdminBuyerDetail,
  useBanBuyer,
  useRemoveBuyerStrike,
  useUnbanBuyer,
} from '../../lib/admin-buyers';
import { ApiError } from '../../lib/api-client';
import { cn } from '../../lib/cn';
import { formatDate, formatNumber, formatPrice, formatWindow } from '../../lib/format';
import { initials } from '../../lib/initials';
import { Badge } from '../../ui/badge';
import { Dialog } from '../../ui/dialog';
import { DataTable, type DataTableColumn } from '../../ui/table';
import { BuyerStatusPill } from './buyers-page';
import { CheckIcon, ChevronLeftIcon, InfoIcon, MinusIcon, PauseIcon } from './icons';

/** The reason gate for the destructive pause (same bar as venue lifecycle). */
const REASON_MIN = 5;

type BanDuration = '30' | '90' | 'permanent';

/**
 * Pill tone per reservation outcome (Navike list). Exhaustive Record — a new
 * status breaks compilation here instead of silently rendering unstyled.
 */
const OUTCOME_TONE: Record<
  ReservationStatus,
  'success' | 'warning' | 'danger' | 'accent' | 'neutral'
> = {
  RESERVED: 'accent',
  COLLECTED: 'success',
  AUTO_CLOSED: 'success',
  NO_SHOW: 'danger',
  CANCELLED_ON_TIME: 'neutral',
  CANCELLED_LATE: 'warning',
  CANCELLED_BY_VENUE: 'warning',
};

/** The 52px initials avatar of the buyer card header. */
function BuyerAvatar({ name }: { name: string }) {
  return (
    <div className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-2xl bg-tint font-display text-[19px] font-bold text-tint-ink">
      {initials(name)}
    </div>
  );
}

/** Mono uppercase card label (right-column cards). */
function CardLabel({ text }: { text: string }) {
  return (
    <div className="mb-3.5 font-mono text-[10.5px] uppercase tracking-[0.09em] text-muted">
      {text}
    </div>
  );
}

/** The paused-account banner with the unban action. */
function PausedBanner({ detail }: { detail: AdminBuyerDetail }) {
  const { t, i18n } = useTranslation('admin');
  const unban = useUnbanBuyer(detail.id);
  const title =
    detail.banExpiresAt === null
      ? t('buyers.bannedPermanent')
      : t('buyers.bannedUntil', { date: formatDate(detail.banExpiresAt, i18n.language) });
  return (
    <div className="flex items-start gap-[13px] rounded-2xl border border-danger bg-danger-soft px-[17px] py-[15px]">
      <InfoIcon size={19} className="mt-px flex-none text-danger-ink" />
      <div className="min-w-0 flex-1">
        <div className="text-[14.5px] font-bold text-danger-ink">{title}</div>
        {detail.banContext ? (
          <div className="mt-1 text-[13px] leading-normal text-danger-ink opacity-90">
            {t('buyers.bannedByLine', {
              reason: detail.banContext.reason ?? '—',
              byName: detail.banContext.byName ?? t('buyers.bannedAuto'),
              date: formatDate(detail.banContext.at, i18n.language),
            })}
          </div>
        ) : null}
        {unban.isError ? (
          <p role="alert" className="mt-1 text-[13px] font-semibold text-danger-ink">
            {t('buyers.actionError')}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        disabled={unban.isPending}
        onClick={() => {
          unban.mutate();
        }}
        className="whitespace-nowrap rounded-[11px] border border-danger px-3.5 py-[9px] text-[13.5px] font-bold text-danger-ink disabled:opacity-50"
      >
        {t('buyers.unbanAction')}
      </button>
    </div>
  );
}

type RemovableStrike = AdminBuyerDetail['strikes'][number];

/** Modal · Ukloni strajk. */
function RemoveStrikeDialog({
  detail,
  strike,
  onClose,
}: {
  detail: AdminBuyerDetail;
  strike: RemovableStrike | null;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const remove = useRemoveBuyerStrike(detail.id);

  const confirm = () => {
    if (!strike) return;
    remove.mutate(
      { strikeId: strike.id },
      {
        onSuccess: onClose,
        onError: (error) => {
          // 404 on repeat = already removed — the settle refetch reconciles.
          if (error instanceof ApiError && error.status === 404) onClose();
        },
      },
    );
  };

  const showError =
    remove.isError && !(remove.error instanceof ApiError && remove.error.status === 404);

  return (
    <Dialog
      open={strike !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t('buyers.removeTitle')}
      titleClassName="text-[21px] font-semibold"
      overlayClassName="bg-ink/45"
      contentClassName="admin-scope max-w-[508px] rounded-[20px] border-border-strong px-[26px] py-6 shadow-none"
    >
      {strike ? (
        <>
          <p className="mb-4 mt-2 text-sm leading-[1.55] text-muted">
            {t('buyers.removeSub', {
              name: detail.name,
              reason: t(`strikeReason.${strike.reason}`),
              date: formatDate(strike.at, i18n.language),
            })}
          </p>
          <div className="flex flex-col gap-[9px] rounded-[14px] border border-border bg-bg px-4 py-3.5 text-[13.5px] text-ink">
            <div className="flex gap-[9px]">
              <span className="text-success-ink">✓</span>
              <span>
                <Trans
                  t={t}
                  i18nKey="buyers.removeRow1"
                  count={detail.activeStrikes - 1}
                  values={{ total: detail.activeStrikes }}
                  components={{ b: <b /> }}
                />
              </span>
            </div>
            <div className="flex gap-[9px]">
              <span className="text-success-ink">✓</span>
              <span>{t('buyers.removeRow2')}</span>
            </div>
            <div className="flex gap-[9px]">
              <span className="text-muted">•</span>
              <span>{t('buyers.removeRow3')}</span>
            </div>
          </div>
          {showError ? (
            <p role="alert" className="mt-3 text-sm text-danger-ink">
              {t('buyers.actionError')}
            </p>
          ) : null}
          <div className="mt-5 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-border-strong px-4 py-[11px] text-sm font-semibold text-muted"
            >
              {t('buyers.cancel')}
            </button>
            <button
              type="button"
              disabled={remove.isPending}
              onClick={confirm}
              className="rounded-xl bg-primary-strong px-[18px] py-[11px] text-sm font-bold text-on-primary disabled:opacity-50"
            >
              {t('buyers.removeConfirm')}
            </button>
          </div>
        </>
      ) : null}
    </Dialog>
  );
}

/** Modal · Pauziraj nalog (danger). */
function PauseDialog({
  detail,
  open,
  onClose,
}: {
  detail: AdminBuyerDetail;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation('admin');
  const ban = useBanBuyer(detail.id);
  const [reason, setReason] = useState('');
  const [duration, setDuration] = useState<BanDuration>('30');

  const codes = detail.activeReservations.map((r) => `RZ-${r.code}`).join(', ');
  const reasonValid = reason.trim().length >= REASON_MIN;

  const confirm = () => {
    ban.mutate(
      {
        reason: reason.trim(),
        ...(duration === 'permanent' ? {} : { days: Number(duration) }),
      },
      { onSuccess: onClose },
    );
  };

  const durations: { key: BanDuration; label: string }[] = [
    { key: '30', label: t('buyers.duration30') },
    { key: '90', label: t('buyers.duration90') },
    { key: 'permanent', label: t('buyers.durationPermanent') },
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t('buyers.pauseTitle')}
      titleClassName="text-[21px] font-semibold text-danger-ink"
      overlayClassName="bg-ink/45"
      contentClassName="admin-scope max-w-[508px] rounded-[20px] border-danger px-[26px] py-6 shadow-none"
    >
      {/* Pure data (name · email) — no translatable words, so no i18n key. */}
      <p className="mb-4 mt-2 text-sm leading-[1.55] text-muted">
        {`${detail.name} · ${detail.email}`}
      </p>
      <div className="flex flex-col gap-[9px] rounded-[14px] border border-danger bg-danger-soft px-4 py-3.5 text-[13.5px] text-danger-ink">
        <div className="flex gap-[9px]">
          <span>•</span>
          <span>
            <Trans t={t} i18nKey="buyers.pauseRow1" components={{ b: <b /> }} />
          </span>
        </div>
        <div className="flex gap-[9px]">
          <span>•</span>
          <span>
            {codes.length > 0 ? (
              <Trans
                t={t}
                i18nKey="buyers.pauseRow2"
                values={{ codes }}
                components={{ b: <b /> }}
              />
            ) : (
              t('buyers.pauseRow2None')
            )}
          </span>
        </div>
        <div className="flex gap-[9px]">
          <span>•</span>
          <span>{t('buyers.pauseRow3')}</span>
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-2">
        <label htmlFor="pause-reason" className="text-[13px] font-semibold text-muted">
          {t('buyers.pauseReasonLabel')}{' '}
          <span className="text-danger-ink">{t('buyers.reasonRequired')}</span>
        </label>
        <textarea
          id="pause-reason"
          rows={3}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
          }}
          placeholder={t('buyers.pauseReasonPlaceholder')}
          className="resize-none rounded-xl border border-border-strong bg-surface px-[13px] py-[11px] font-sans text-sm text-ink"
        />
        <div className="mt-1 flex items-center gap-2.5">
          <span className="text-[13px] text-muted">{t('buyers.durationLabel')}</span>
          {durations.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={duration === key}
              onClick={() => {
                setDuration(key);
              }}
              className={cn(
                'inline-flex items-center rounded-full px-[13px] py-[7px] text-[13px]',
                duration === key
                  ? 'bg-primary-strong font-bold text-on-primary'
                  : 'border border-border-strong font-semibold text-muted',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {ban.isError ? (
        <p role="alert" className="mt-3 text-sm text-danger-ink">
          {t('buyers.actionError')}
        </p>
      ) : null}
      <div className="mt-5 flex justify-end gap-2.5">
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl border border-border-strong px-4 py-[11px] text-sm font-semibold text-muted"
        >
          {t('buyers.cancel')}
        </button>
        <button
          type="button"
          disabled={!reasonValid || ban.isPending}
          onClick={confirm}
          className="rounded-xl bg-danger px-[18px] py-[11px] text-sm font-bold text-white disabled:opacity-50"
        >
          {t('buyers.pauseConfirm')}
        </button>
      </div>
    </Dialog>
  );
}

/** „Navike": stats grid + Omiljeni lokali + poslednje rezervacije. */
function HabitsCard({ detail }: { detail: AdminBuyerDetail }) {
  const { t, i18n } = useTranslation('admin');

  const stats = [
    { key: 'statTotal', value: detail.stats.totalReservations },
    { key: 'statCollected', value: detail.stats.collected },
    { key: 'statNoShows', value: detail.stats.noShows },
    { key: 'statCancels', value: detail.stats.cancels },
  ] as const;

  return (
    <section className="rounded-[20px] border border-border bg-surface px-6 py-[22px]">
      <div className="mb-4 font-display text-[17px] font-semibold text-ink">
        {t('buyers.habitsTitle')}
      </div>
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        {stats.map(({ key, value }) => (
          <div key={key}>
            <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
              {t(`buyers.${key}`)}
            </div>
            <div className="mt-[3px] font-display text-lg font-bold text-ink tabular-nums">
              {formatNumber(value, i18n.language)}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-5 border-t border-border pt-[18px]">
        <CardLabel text={t('buyers.topVenuesTitle')} />
        {detail.topVenues.length === 0 ? (
          <p className="text-sm text-muted">{t('buyers.topVenuesEmpty')}</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {detail.topVenues.map((venue) => (
              <div
                key={venue.venueName}
                className="flex items-center justify-between gap-2.5 text-[13.5px]"
              >
                <span className="min-w-0 font-semibold text-ink">{venue.venueName}</span>
                <span className="whitespace-nowrap text-[12.5px] text-muted tabular-nums">
                  {t('buyers.topVenueLine', {
                    count: venue.collectedCount,
                    date: formatDate(new Date(`${venue.lastCollectedAt}T00:00:00`), i18n.language),
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-5 border-t border-border pt-[18px]">
        <CardLabel text={t('buyers.recentTitle')} />
        {detail.recentOutcomes.length === 0 ? (
          <p className="text-sm text-muted">{t('buyers.recentEmpty')}</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {detail.recentOutcomes.map((outcome) => (
              <div
                key={outcome.reservationId}
                className="flex items-center justify-between gap-2.5 text-[13.5px]"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="font-mono text-[12.5px] font-bold text-primary-text">
                    {`RZ-${outcome.code}`}
                  </span>
                  <span className="truncate font-semibold text-ink">{outcome.venueName}</span>
                </span>
                <span className="flex items-center gap-2.5 whitespace-nowrap">
                  <span className="text-[12.5px] text-muted tabular-nums">
                    {formatDate(new Date(`${outcome.date}T00:00:00`), i18n.language)}
                  </span>
                  <Badge
                    tone={OUTCOME_TONE[outcome.status]}
                    className="py-[2px] font-semibold tracking-normal"
                  >
                    {/* Reservation statuses already ship in the venue namespace. */}
                    {t(`status.${outcome.status}`, { ns: 'venue' })}
                  </Badge>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/** The buyer card: identity + strikes + navike left, context right. */
function BuyerCard({ detail }: { detail: AdminBuyerDetail }) {
  const { t, i18n } = useTranslation('admin');
  const [removeTarget, setRemoveTarget] = useState<RemovableStrike | null>(null);
  const [pauseOpen, setPauseOpen] = useState(false);

  const banned = detail.effectiveStatus === 'BANNED';

  const strikeColumns: DataTableColumn<RemovableStrike>[] = [
    {
      key: 'reason',
      label: t('buyers.colReason'),
      render: (row) => (
        <span className="font-semibold text-ink">{t(`strikeReason.${row.reason}`)}</span>
      ),
    },
    {
      key: 'at',
      label: t('buyers.colDate'),
      cellClassName: 'tabular-nums',
      render: (row) => formatDate(row.at, i18n.language),
    },
    {
      key: 'expiresAt',
      label: t('buyers.colExpires'),
      cellClassName: 'tabular-nums',
      render: (row) => (
        <span className="text-muted">{formatDate(row.expiresAt, i18n.language)}</span>
      ),
    },
    {
      key: 'action',
      label: t('buyers.colAction'),
      align: 'right',
      render: (row) => (
        <span className="flex justify-end">
          <button
            type="button"
            title={t('buyers.removeStrikeAction')}
            aria-label={t('buyers.removeStrikeAction')}
            onClick={() => {
              setRemoveTarget(row);
            }}
            className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-border bg-surface text-muted"
          >
            <MinusIcon />
          </button>
        </span>
      ),
    },
  ];

  return (
    <div className="grid grid-cols-1 items-start gap-[18px] xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="flex min-w-0 flex-col gap-4">
        {/* Identity card */}
        <section className="rounded-[20px] border border-border bg-surface px-6 py-[22px]">
          {banned ? (
            <div className="mb-[18px]">
              <PausedBanner detail={detail} />
            </div>
          ) : null}
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3.5">
              <BuyerAvatar name={detail.name} />
              <div className="min-w-0">
                <div className="font-display text-[22px] font-semibold text-ink">{detail.name}</div>
                <div className="mt-[5px] flex flex-wrap items-center gap-2.5 text-[13.5px] text-muted">
                  <span>{detail.email}</span>
                  {detail.emailVerified ? (
                    <span className="inline-flex items-center gap-[5px] rounded-full bg-success-soft px-2 py-0.5 text-[11.5px] font-semibold text-success-ink">
                      <CheckIcon size={11} strokeWidth={3} />
                      {t('buyers.verified')}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
            {!banned ? (
              <button
                type="button"
                onClick={() => {
                  setPauseOpen(true);
                }}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-[11px] border border-border-strong px-3.5 py-[9px] text-[13.5px] font-semibold text-danger-ink"
              >
                <PauseIcon />
                {t('buyers.pauseAction')}
              </button>
            ) : null}
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3.5 border-t border-border pt-[18px] md:grid-cols-4">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                {t('buyers.fieldPhone')}
              </div>
              <div className="mt-[5px] font-mono text-sm font-semibold text-ink">
                {detail.phoneMasked}
              </div>
            </div>
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                {t('buyers.fieldMemberSince')}
              </div>
              <div className="mt-[5px] text-sm font-semibold text-ink">
                {formatDate(detail.memberSince, i18n.language)}
              </div>
            </div>
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                {t('buyers.fieldSavedMeals')}
              </div>
              <div className="mt-[3px] font-display text-lg font-bold text-ink tabular-nums">
                {detail.savedMealsCount}
              </div>
            </div>
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                {t('buyers.fieldStatus')}
              </div>
              <div className="mt-1">
                <BuyerStatusPill
                  status={detail.effectiveStatus === 'BANNED' ? 'BANNED' : 'ACTIVE'}
                />
              </div>
            </div>
          </div>
          {detail.priorityTokens.length > 0 ? (
            <div className="mt-3.5 flex flex-col gap-1.5">
              {detail.priorityTokens.map((token) => (
                <div key={token.id} className="font-mono text-xs text-muted">
                  {token.target
                    ? t('buyers.tokenLineTargeted', {
                        date: formatDate(token.expiresAt, i18n.language),
                        venue: token.target.venueName,
                      })
                    : t('buyers.tokenLine', {
                        date: formatDate(token.expiresAt, i18n.language),
                      })}
                </div>
              ))}
            </div>
          ) : null}
        </section>

        {/* Strajkovi */}
        <section className="overflow-hidden rounded-[20px] border border-border bg-surface">
          <div className="flex items-center justify-between gap-3 px-[22px] pb-3.5 pt-[18px]">
            <span className="font-display text-[17px] font-semibold text-ink">
              {t('buyers.strikesTitle')}
            </span>
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
              {t('buyers.strikesMeta', {
                count: detail.activeStrikes,
                threshold: detail.banThreshold,
              })}
            </span>
          </div>
          <DataTable<RemovableStrike>
            columns={strikeColumns}
            rows={detail.strikes}
            rowKey={(row) => row.id}
            emptyText={t('buyers.strikesEmpty')}
            cellPadding="px-[22px] py-[13px]"
            headerCellPadding="px-[22px] py-[11px]"
            headerRowClassName="border-y border-border text-[10px]"
          />
        </section>

        {/* Navike */}
        <HabitsCard detail={detail} />
      </div>

      <div className="flex flex-col gap-4">
        {/* Aktivne rezervacije */}
        <section className="rounded-[20px] border border-border bg-surface px-5 py-[18px]">
          <CardLabel text={t('buyers.reservationsTitle')} />
          {detail.activeReservations.length === 0 ? (
            <p className="text-sm text-muted">{t('buyers.reservationsEmpty')}</p>
          ) : (
            <>
              <div className="flex flex-col gap-2.5">
                {detail.activeReservations.map((reservation) => (
                  <div
                    key={reservation.id}
                    className="rounded-[14px] border border-border bg-surface-2 px-[15px] py-[13px]"
                  >
                    <div className="flex items-center justify-between gap-2.5">
                      <span className="font-mono text-[12.5px] font-bold text-primary-text">
                        {`RZ-${reservation.code}`}
                      </span>
                      <Badge tone="success" className="py-[2px] font-semibold tracking-normal">
                        {t('buyers.reservationActive')}
                      </Badge>
                    </div>
                    <div className="mt-[7px] text-sm font-semibold text-ink">
                      {`${reservation.venueName} — ${reservation.venueAddress}`}
                    </div>
                    <div className="mt-[3px] text-[13px] text-muted tabular-nums">
                      {`${formatDate(new Date(`${reservation.date}T00:00:00`), i18n.language)} · ${formatWindow(reservation.windowStartUtc, reservation.windowEndUtc, i18n.language)} · ${formatPrice(reservation.price, i18n.language)}`}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-[11px] text-[12.5px] text-muted">
                {t('buyers.reservationsNote')}
              </div>
            </>
          )}
        </section>

        {/* Poslednje ocene */}
        <section className="rounded-[20px] border border-border bg-surface px-5 py-[18px]">
          <CardLabel text={t('buyers.ratingsTitle')} />
          {detail.lastRatings.length === 0 ? (
            <p className="text-sm text-muted">{t('buyers.ratingsEmpty')}</p>
          ) : (
            <div className="flex flex-col gap-3">
              {detail.lastRatings.map((rating, index) => (
                <div key={`${rating.venueName}-${rating.date.toISOString()}`}>
                  {index > 0 ? <div className="mb-3 h-px bg-border" /> : null}
                  <div className="flex items-center justify-between gap-2.5 text-[13.5px]">
                    <div className="min-w-0">
                      <div className="font-semibold text-ink">{rating.venueName}</div>
                      <div className="mt-px text-[12.5px] text-muted">
                        {formatDate(rating.date, i18n.language)}
                      </div>
                    </div>
                    <span className="flex items-center gap-2">
                      {!rating.countsNow ? (
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[10.5px] text-muted">
                          {t('buyers.ratingNotCounted')}
                        </span>
                      ) : null}
                      <span className="font-display font-bold text-accent-ink tabular-nums">
                        {`★ ${String(rating.stars)}`}
                      </span>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <RemoveStrikeDialog
        detail={detail}
        strike={removeTarget}
        onClose={() => {
          setRemoveTarget(null);
        }}
      />
      <PauseDialog
        detail={detail}
        open={pauseOpen}
        onClose={() => {
          setPauseOpen(false);
        }}
      />
    </div>
  );
}

/** The list params the breadcrumb restores (mirrors the buyers-page URL state). */
const LIST_PARAM_KEYS = ['q', 'status', 'sort', 'desc', 'page'] as const;

/**
 * The buyer profile at /admin/buyers/:id: the card
 * (identity, pause, strikes, reservations, ratings, tokens) plus „Navike".
 * The list params ride along in the URL so the breadcrumb restores the exact
 * table view (invoice-statement precedent).
 */
export function AdminBuyerProfilePage() {
  const { id = '' } = useParams();
  const { t } = useTranslation('admin');
  const [searchParams] = useSearchParams();
  const detail = useAdminBuyerDetail(id);

  const backSearch = (() => {
    const keep = new URLSearchParams();
    for (const key of LIST_PARAM_KEYS) {
      const value = searchParams.get(key);
      if (value !== null) keep.set(key, value);
    }
    const qs = keep.toString();
    return qs.length > 0 ? `?${qs}` : '';
  })();

  const breadcrumb = (
    <Link
      to={`/admin/buyers${backSearch}`}
      className="mb-3.5 flex w-fit items-center gap-2 text-[13.5px] font-semibold text-muted"
    >
      <ChevronLeftIcon />
      {t('buyers.backToList')}
    </Link>
  );

  if (detail.isPending) {
    return (
      <div>
        {breadcrumb}
        <p className="text-muted">{t('shell.loading')}</p>
      </div>
    );
  }
  if (detail.isError || !detail.data) {
    return (
      <div>
        {breadcrumb}
        <p role="alert" className="text-danger-ink">
          {t('buyers.detailError')}
        </p>
      </div>
    );
  }
  return (
    <div>
      {breadcrumb}
      <BuyerCard detail={detail.data} />
    </div>
  );
}
