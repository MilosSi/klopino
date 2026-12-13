import { ArrowsClockwise, X } from '@phosphor-icons/react';
import type { ReservationStatus, VenueReservationResponse } from '@so/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import klopinoMark from '../../assets/klopino-mark.png';
import { cn } from '../../lib/cn';
import { errorMessageKey } from '../../lib/error-code';
import { formatPrice, formatTime } from '../../lib/format';
import { useConfirmPickup, useMarkNoShow, useVenueCancel } from '../../lib/venue-day';
import { CancelReasonDialog } from './cancel-reason-dialog';
import {
  formatCountdown,
  isExpiredWaiting,
  statusTone,
  windowPhase,
  type StatusTone,
} from './day-logic';

type Filter = 'all' | 'waiting' | 'collected' | 'other';

const FILTERS: readonly Filter[] = ['all', 'waiting', 'collected', 'other'];

/** Handoff order: waiting → collected → no-show → expired → cancelled. */
const SORT_ORDER: Record<ReservationStatus, number> = {
  RESERVED: 0,
  COLLECTED: 1,
  NO_SHOW: 2,
  AUTO_CLOSED: 3,
  CANCELLED_LATE: 4,
  CANCELLED_ON_TIME: 5,
  CANCELLED_BY_VENUE: 6,
};

const ACCENT_BAR: Record<StatusTone, string> = {
  warning: 'bg-warning',
  success: 'bg-success',
  danger: 'bg-danger',
  info: 'bg-info',
  neutral: 'bg-border-strong',
};

const PILL: Record<StatusTone, string> = {
  warning: 'bg-warning-soft text-warning-ink',
  success: 'bg-success-soft text-success-ink',
  danger: 'bg-danger-soft text-danger-ink',
  info: 'bg-info-soft text-info-ink',
  neutral: 'bg-surface-2 text-muted',
};

const DOT: Record<StatusTone, string> = {
  warning: 'bg-warning',
  success: 'bg-success',
  danger: 'bg-danger',
  info: 'bg-info',
  neutral: 'bg-border-strong',
};

function inFilter(reservation: VenueReservationResponse, filter: Filter, now: Date): boolean {
  // An expired waiting row is no longer actionable — it belongs under Ostalo
  // the moment its grace deadline passes, not when the auto-close cron runs.
  const waiting = reservation.status === 'RESERVED' && !isExpiredWaiting(reservation, now);
  switch (filter) {
    case 'all':
      return true;
    case 'waiting':
      return waiting;
    case 'collected':
      return reservation.status === 'COLLECTED';
    case 'other':
      return !waiting && reservation.status !== 'COLLECTED';
    default: {
      const exhaustive: never = filter;
      throw new Error(String(exhaustive));
    }
  }
}

function ReservationRow({
  reservation,
  venueId,
  now,
}: {
  reservation: VenueReservationResponse;
  venueId: string;
  now: Date;
}) {
  const { t, i18n } = useTranslation('venue');
  const confirm = useConfirmPickup(venueId);
  const noShow = useMarkNoShow(venueId);
  const venueCancel = useVenueCancel(venueId);
  const [cancelOpen, setCancelOpen] = useState(false);

  const phase = windowPhase(reservation, now);
  const expired = isExpiredWaiting(reservation, now);
  const waiting = reservation.status === 'RESERVED' && !expired;
  const canConfirm = waiting && phase !== 'CLOSED';
  const canNoShow = waiting && phase === 'GRACE';
  const tone: StatusTone = expired ? 'neutral' : statusTone(reservation.status);
  const error = confirm.error ?? noShow.error;

  const detail = expired
    ? // Past the grace deadline: O8 books it as sold — say so while the
      // auto-close cron (≤10 min) catches up.
      t('listV3.autoClosing')
    : waiting
      ? phase === 'GRACE'
        ? t('list.graceNote', {
            at: formatTime(reservation.noShowDeadlineUtc, i18n.language),
            time: formatCountdown(reservation.noShowDeadlineUtc, now),
          })
        : t('listV3.reservedUntil', {
            time: formatTime(reservation.windowEndUtc, i18n.language),
          })
      : null;

  return (
    <li className="rounded-[14px] px-3 py-3.5 transition-colors hover:bg-surface-2">
      {/* On a phone the action buttons wrap under the details instead of
          squeezing the buyer's name and deadline out of the row. */}
      <div className="flex flex-wrap items-center gap-3.5">
        <span
          aria-hidden="true"
          className={cn('h-[38px] w-1.5 shrink-0 rounded-[3px]', ACCENT_BAR[tone])}
        />
        <span
          className={cn(
            'shrink-0 font-mono text-[22px] font-bold tracking-[0.14em]',
            waiting ? 'text-ink' : 'text-muted',
          )}
        >
          {reservation.code}
        </span>
        <span className="min-w-36 flex-1">
          <span
            className={cn(
              'block truncate text-[13.5px] font-semibold',
              waiting ? 'text-ink' : 'text-muted',
            )}
          >
            {reservation.buyerName}
          </span>
          {/* Kasa line: WHICH bag to hand over and what to ring up —
              prominent, the worker reads it while confirming. */}
          <span
            className={cn(
              'block truncate text-[12.5px] font-semibold',
              waiting ? 'text-ink' : 'text-muted',
            )}
          >
            {`${t(`bagCategory.${reservation.category}`)} · ${formatPrice(reservation.price, i18n.language)}`}
          </span>
          {detail ? (
            <span className="block text-[12px] text-muted tabular-nums">{detail}</span>
          ) : null}
        </span>
        {canConfirm ? (
          <span className="ml-auto flex shrink-0 gap-2">
            {canNoShow ? (
              <button
                type="button"
                onClick={() => noShow.mutate({ reservationId: reservation.id })}
                disabled={confirm.isPending || noShow.isPending || venueCancel.isPending}
                className="rounded-[11px] bg-danger-soft px-3 py-2 text-[13px] font-bold text-danger-ink transition-transform hover:brightness-[0.97] active:translate-y-px disabled:opacity-50"
              >
                {t('list.noShow')}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() =>
                confirm.mutate({ reservationId: reservation.id, collectedVia: 'VENUE_CODE' })
              }
              disabled={confirm.isPending || noShow.isPending || venueCancel.isPending}
              className="rounded-[11px] bg-success-soft px-3.5 py-2 text-[13px] font-bold text-success-ink outline outline-1 outline-success/40 transition-transform hover:brightness-[0.97] active:translate-y-px disabled:opacity-50"
            >
              {t('pickup.confirm')}
            </button>
            <button
              type="button"
              aria-label={t('list.cancel')}
              title={t('list.cancel')}
              onClick={() => {
                // A stale failure from an earlier attempt must not greet a
                // freshly opened dialog — reset before showing it.
                venueCancel.reset();
                setCancelOpen(true);
              }}
              disabled={confirm.isPending || noShow.isPending || venueCancel.isPending}
              className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[11px] border border-border-strong bg-surface text-ink transition-colors hover:bg-surface-2 disabled:opacity-50"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </span>
        ) : (
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-bold',
              PILL[tone],
            )}
          >
            <span aria-hidden="true" className={cn('h-[7px] w-[7px] rounded-full', DOT[tone])} />
            {expired ? t('listV3.expired') : t(`status.${reservation.status}`)}
          </span>
        )}
      </div>
      {error ? (
        <p role="alert" className="mt-2 pl-5 text-sm text-danger-ink">
          {t(errorMessageKey(error))}
        </p>
      ) : null}
      {cancelOpen ? (
        <CancelReasonDialog
          onClose={() => setCancelOpen(false)}
          onConfirm={(request) =>
            venueCancel.mutate(
              { reservationId: reservation.id, ...request },
              { onSuccess: () => setCancelOpen(false) },
            )
          }
          pending={venueCancel.isPending}
          error={venueCancel.error}
          title={t('cancelReason.rowTitle')}
          confirmLabel={t('cancelReason.rowConfirm')}
        />
      ) : null}
    </li>
  );
}

/**
 * "Rezervacije danas" (v3): live filter chips with counts, accent-bar rows,
 * inline confirm for waiting pickups (+ the S4 no-show action in the grace
 * window), status pills for the rest.
 */
export function ReservationList({
  venueId,
  reservations,
  now,
  onRefresh,
  refreshing,
}: {
  venueId: string;
  reservations: VenueReservationResponse[];
  now: Date;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const { t } = useTranslation('venue');
  const [filter, setFilter] = useState<Filter>('all');

  const counts: Record<Filter, number> = {
    all: reservations.length,
    waiting: reservations.filter((r) => inFilter(r, 'waiting', now)).length,
    collected: reservations.filter((r) => inFilter(r, 'collected', now)).length,
    other: reservations.filter((r) => inFilter(r, 'other', now)).length,
  };
  const filterLabel: Record<Filter, string> = {
    all: t('listV3.all'),
    waiting: t('listV3.waiting'),
    collected: t('listV3.collected'),
    other: t('listV3.other'),
  };

  const rows = reservations
    .filter((reservation) => inFilter(reservation, filter, now))
    .sort((a, b) => {
      const order = SORT_ORDER[a.status] - SORT_ORDER[b.status];
      return order !== 0 ? order : a.createdAt.getTime() - b.createdAt.getTime();
    });

  return (
    <div className="zc rounded-[22px] border border-border bg-surface">
      <div className="flex items-center justify-between gap-3 px-6 pt-5">
        <h2 className="flex items-center gap-2 font-display text-[19px] font-semibold text-ink">
          {t('list.title')}
          <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[13px] font-bold text-muted tabular-nums">
            {counts.all}
          </span>
        </h2>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="flex items-center gap-1.5 rounded-[11px] border border-border-strong bg-surface px-3 py-2 text-[13px] font-semibold text-ink transition-colors hover:bg-surface-2 disabled:opacity-50"
        >
          <ArrowsClockwise
            size={14}
            aria-hidden="true"
            className={refreshing ? 'animate-spin motion-reduce:animate-none' : undefined}
          />
          {t('listV3.refresh')}
        </button>
      </div>

      <div className="flex flex-wrap gap-2 px-6 pt-4">
        {FILTERS.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={filter === option}
            onClick={() => setFilter(option)}
            className={cn(
              'flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] transition-colors',
              filter === option
                ? 'border-primary-strong bg-primary/10 font-bold text-primary-text'
                : 'border-border-strong bg-surface font-semibold text-ink hover:bg-surface-2',
            )}
          >
            {filterLabel[option]}
            <span
              className={cn(
                'rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums',
                filter === option ? 'bg-primary/15 text-primary-text' : 'bg-surface-2 text-muted',
              )}
            >
              {counts[option]}
            </span>
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 py-10">
          <img src={klopinoMark} alt="" className="h-12 w-12 opacity-30" />
          <p className="text-sm text-muted">
            {counts.all === 0 ? t('list.empty') : t('listV3.emptyFilter')}
          </p>
        </div>
      ) : (
        <ul className="space-y-0.5 px-3 pb-3 pt-2">
          {rows.map((reservation) => (
            <ReservationRow
              key={reservation.id}
              reservation={reservation}
              venueId={venueId}
              now={now}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
