import { CheckCircle, Clock } from '@phosphor-icons/react';
import type { VenueDailyOfferResponse, VenueResponse } from '@so/contracts';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../../lib/api-client';
import { cn } from '../../lib/cn';
import { formatDayHeading, formatTime } from '../../lib/format';
import { useDailyOffers, useTodayReservations } from '../../lib/venue-day';
import { Button } from '../../ui/button';
import { Card } from '../../ui/card';
import { countsByOffer, dayFinished, EMPTY_DAY_COUNTS } from './day-logic';
import { NotesStrip } from './notes/notes-strip';
import { OfferHero } from './offer-hero';
import { PickupPanel } from './pickup-panel';
import { ReservationList } from './reservation-list';
import { useNow } from './use-now';

function offersPill(
  offers: readonly VenueDailyOfferResponse[],
  finished: boolean,
): { className: string; key: string } {
  // Day-over trumps everything: the window has ended and nothing is actionable.
  if (finished) return { className: 'bg-surface-2 text-muted', key: 'offer.status.dayDone' };
  // One pill for the whole day — closed only when EVERY category is
  // closed; sold out only when nothing remains across the live categories.
  if (offers.every((offer) => offer.status === 'CLOSED'))
    return { className: 'bg-surface-2 text-muted', key: 'offer.status.CLOSED' };
  const remaining = offers
    .filter((offer) => offer.status === 'PUBLISHED')
    .reduce((sum, offer) => sum + offer.bagCountRemaining, 0);
  if (remaining === 0)
    return { className: 'bg-warning-soft text-warning-ink', key: 'offer.status.soldOut' };
  return { className: 'bg-success-soft text-success-ink', key: 'offer.status.PUBLISHED' };
}

function Skeleton({ className }: { className: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-lg bg-surface-2 motion-reduce:animate-none ${className}`}
    />
  );
}

/**
 * "Danas" — the register console: page header with the live
 * clock and pickup-window chip, offer hero + pickup console on the left,
 * live reservations on the right. One column on phones (the primary till
 * device), two columns from lg.
 */
export function DayDashboard({
  venueId,
  venues,
}: {
  venueId: string;
  venues: Pick<VenueResponse, 'id' | 'name'>[];
}) {
  const { t, i18n } = useTranslation('venue');
  const offersQuery = useDailyOffers(venueId);
  const reservationsQuery = useTodayReservations(venueId);

  // The console shows a live clock, so the second-tick always runs here.
  const now = useNow(true);
  const reservations = reservationsQuery.data ?? [];
  // Counts are grouped PER OFFER — each category hero gets its own
  // numbers (tiles, stepper floor, close-and-cancel warning), never the day's.
  const offerCounts = countsByOffer(reservations, now);

  if (offersQuery.isPending || reservationsQuery.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-52" />
        <div className="grid grid-cols-1 gap-[18px] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <div className="space-y-[18px]">
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-80 w-full" />
          </div>
          <Skeleton className="h-96 w-full" />
        </div>
      </div>
    );
  }

  if (offersQuery.isError || reservationsQuery.isError) {
    const error = offersQuery.error ?? reservationsQuery.error;
    return (
      <Card>
        <p className="text-sm font-medium text-ink">{t('errors.loadFailed')}</p>
        {error instanceof ApiError && error.requestId ? (
          <p className="mt-1 text-xs text-muted">
            {t('errors.requestId', { id: error.requestId })}
          </p>
        ) : null}
        <Button
          variant="secondary"
          className="mt-3"
          onClick={() => {
            void offersQuery.refetch();
            void reservationsQuery.refetch();
          }}
        >
          {t('a11y.retry')}
        </Button>
      </Card>
    );
  }

  // Up to one offer per category (ladder-ordered by the API). They share
  // the pickup window, so the header chip reads it from the first row; the
  // finished check uses the latest end defensively.
  const offers = offersQuery.data ?? [];
  const firstOffer = offers[0];
  const lastWindowEnd = offers.reduce(
    (latest, offer) => (offer.windowEndUtc > latest ? offer.windowEndUtc : latest),
    firstOffer?.windowEndUtc ?? now,
  );
  const pill = firstOffer
    ? offersPill(offers, dayFinished(lastWindowEnd, reservations, now))
    : null;

  return (
    <div className="space-y-[18px]">
      {/* Page header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 font-display text-[32px] font-semibold text-ink">
            {t('nav.today')}
            {pill ? (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-bold',
                  pill.className,
                )}
              >
                <CheckCircle size={14} aria-hidden="true" />
                {t(pill.key)}
              </span>
            ) : null}
          </h1>
          <p className="mt-0.5 text-[15px] text-muted">
            {formatDayHeading(now, i18n.language)} ·{' '}
            <span className="font-semibold text-ink">{t('day.registerScreen')}</span>
          </p>
        </div>
        <div className="flex items-center gap-4">
          {firstOffer ? (
            <div className="flex items-center gap-2.5 rounded-[13px] border border-border bg-surface px-3.5 py-2">
              <Clock size={18} aria-hidden="true" className="text-primary-text" />
              <span>
                <span className="block font-mono text-[9.5px] uppercase tracking-[0.09em] text-muted">
                  {t('day.windowChip')}
                </span>
                <span className="block font-mono text-sm font-bold text-ink tabular-nums">
                  {formatTime(firstOffer.windowStartUtc, i18n.language)} –{' '}
                  {formatTime(firstOffer.windowEndUtc, i18n.language)}
                </span>
              </span>
            </div>
          ) : null}
          <div className="text-right">
            <span className="block font-mono text-[9.5px] uppercase tracking-[0.09em] text-muted">
              {t('day.currentTime')}
            </span>
            <span className="block font-mono text-xl font-bold text-ink tabular-nums">
              {formatTime(now, i18n.language)}
            </span>
          </div>
        </div>
      </div>

      <NotesStrip venueId={venueId} venues={venues} />

      {/* Console grid */}
      <div className="grid grid-cols-1 items-start gap-[18px] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <div className="animate-rise space-y-[18px]">
          {/* One hero per category offer; the empty state stays a single
              hero with the ad-hoc publish (the server publishes ALL lines). */}
          {offers.length === 0 ? (
            <OfferHero venueId={venueId} offer={null} counts={EMPTY_DAY_COUNTS} />
          ) : (
            offers.map((offer) => (
              <OfferHero
                key={offer.id}
                venueId={venueId}
                offer={offer}
                counts={offerCounts.get(offer.id) ?? EMPTY_DAY_COUNTS}
              />
            ))
          )}
          <PickupPanel venueId={venueId} />
        </div>
        <div className="animate-rise" style={{ animationDelay: '80ms' }}>
          <ReservationList
            venueId={venueId}
            reservations={reservations}
            now={now}
            onRefresh={() => {
              void offersQuery.refetch();
              void reservationsQuery.refetch();
            }}
            refreshing={offersQuery.isRefetching || reservationsQuery.isRefetching}
          />
        </div>
      </div>
    </div>
  );
}
