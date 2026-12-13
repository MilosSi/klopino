import { Pause } from '@phosphor-icons/react';
import type { VenueDailyOfferResponse } from '@so/contracts';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { errorMessageKey } from '../../lib/error-code';
import { CURRENCY_UNIT, localeTag } from '../../lib/format';
import { useAdjustOffer, usePublishToday } from '../../lib/venue-day';
import { CancelReasonDialog } from './cancel-reason-dialog';
import type { CancelReasonRequest } from './cancel-reason-logic';
import type { DayCounts } from './day-logic';

function StatTile({
  dotClass,
  count,
  countClass,
  label,
}: {
  dotClass: string;
  count: number;
  countClass: string;
  label: string;
}) {
  return (
    <div className="rounded-[13px] border border-border bg-surface/70 px-3.5 py-3">
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className={cn('h-[9px] w-[9px] rounded-full', dotClass)} />
        <span className={cn('font-display text-2xl font-bold tabular-nums', countClass)}>
          {count}
        </span>
      </span>
      <span className="mt-0.5 block text-xs text-muted">{label}</span>
    </div>
  );
}

function StepButton({
  glyph,
  label,
  onClick,
  disabled,
}: {
  glyph: '+' | '−';
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-[46px] w-[46px] items-center justify-center rounded-[13px] border border-border-strong bg-surface text-xl font-semibold text-ink transition-colors hover:bg-surface-2 active:translate-y-px disabled:pointer-events-none disabled:opacity-40"
    >
      {glyph}
    </button>
  );
}

/**
 * "Današnja ponuda" hero (v3 register console): the day's real state at a
 * glance — remaining count as the thesis, segmented picked/waiting progress,
 * three mini-stats, and the publish stepper + close control.
 */
export function OfferHero({
  venueId,
  offer,
  counts,
}: {
  venueId: string;
  offer: VenueDailyOfferResponse | null;
  counts: DayCounts;
}) {
  const { t, i18n } = useTranslation('venue');
  const adjust = useAdjustOffer(venueId);
  const publishToday = usePublishToday(venueId);
  const [confirmingClose, setConfirmingClose] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [publishDraft, setPublishDraft] = useState(1);

  const heroFrame = (children: ReactNode) => (
    <div
      className="zc-hero rounded-[22px] border border-border-strong p-6 pb-5"
      style={{
        background:
          'linear-gradient(158deg, var(--color-surface) 0%, var(--color-accent-soft-bg) 160%)',
      }}
    >
      {children}
    </div>
  );

  if (!offer) {
    // Ad-hoc publish (publish on demand): the schedule said no, the venue says yes —
    // one tap creates today's offer from the template; count adjusts after.
    return heroFrame(
      <>
        <p className="font-mono text-[11px] uppercase tracking-[0.09em] text-muted">
          {t('day.microTitle')}
        </p>
        <p className="mt-4 font-display text-lg font-semibold text-ink">{t('offer.emptyTitle')}</p>
        <p className="mt-1 text-sm text-muted">{t('offer.emptyBody')}</p>
        <button
          type="button"
          onClick={() => publishToday.mutate()}
          disabled={publishToday.isPending}
          className="mt-4 rounded-[12px] bg-success-soft px-4 py-2.5 text-sm font-bold text-success-ink transition-transform hover:brightness-[0.97] active:translate-y-px disabled:opacity-50"
        >
          {publishToday.isPending ? t('offer.publishingToday') : t('offer.publishToday')}
        </button>
        {publishToday.isError ? (
          <p role="alert" className="mt-2 text-sm text-danger-ink">
            {t(errorMessageKey(publishToday.error))}
          </p>
        ) : null}
      </>,
    );
  }

  const closed = offer.status === 'CLOSED';
  const total = offer.bagCountTotal;
  // Counts are THIS offer's own (grouped per category upstream); the
  // clamps stay as a defensive belt against a momentarily stale total.
  const pctCollected = total > 0 ? Math.min(100, (counts.collected / total) * 100) : 0;
  const pctWaiting = total > 0 ? Math.min(100 - pctCollected, (counts.waiting / total) * 100) : 0;

  const applyTotal = (bagCountTotal: number) => {
    adjust.mutate({ offerId: offer.id, bagCountTotal });
    setConfirmingClose(false);
  };

  // Two close intents. A soft close only stops NEW reservations (waiting
  // buyers still collect) and mutates right away; the destructive option also
  // VENUE_CANCELs them, which needs a reason, so it opens the
  // CancelReasonDialog instead of mutating immediately.
  const closeSoft = () => {
    adjust.mutate({ offerId: offer.id, bagCountTotal: 0 });
    setConfirmingClose(false);
  };

  const confirmCancelClose = (request: CancelReasonRequest) => {
    adjust.mutate(
      {
        offerId: offer.id,
        bagCountTotal: 0,
        cancelReservations: true,
        cancelReason: request.reason,
        cancelNote: request.note,
      },
      {
        onSuccess: () => {
          setCancelDialogOpen(false);
          setConfirmingClose(false);
        },
      },
    );
  };

  return heroFrame(
    <>
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono text-[11px] uppercase tracking-[0.09em] text-muted">
              {t('day.microTitle')}
            </p>
            {/* Which category this hero sells. */}
            <span className="inline-flex items-center rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-primary-text">
              {t(`bagCategory.${offer.category}`)}
            </span>
          </div>
          <p className="mt-2 flex items-end gap-3">
            <span className="font-display text-[66px] font-bold leading-[0.85] text-ink tabular-nums">
              {offer.bagCountRemaining}
            </span>
            <span className="pb-1 text-base leading-tight text-muted">
              {t('day.remainingBig')}
              <span className="block font-semibold text-ink">
                {t('overview.ofPublished', { published: total })}
              </span>
            </span>
          </p>
        </div>
        <div className="text-right">
          <p className="flex items-baseline justify-end gap-1">
            <span className="font-display text-3xl font-bold text-ink tabular-nums">
              {new Intl.NumberFormat(localeTag(i18n.language), {
                maximumFractionDigits: 0,
              }).format(offer.price)}
            </span>
            <span className="text-[15px] font-semibold text-muted">{CURRENCY_UNIT}</span>
          </p>
          <p className="text-[12.5px] text-muted">{t('day.perBag')}</p>
        </div>
      </div>

      {/* Segmented progress: collected (green) then waiting (amber). */}
      <div
        aria-hidden="true"
        className="mt-4 flex h-[9px] w-full overflow-hidden rounded-[5px] bg-accent-soft"
      >
        <span className="h-full bg-success" style={{ width: `${pctCollected}%` }} />
        <span className="h-full bg-warning" style={{ width: `${pctWaiting}%` }} />
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2.5">
        <StatTile
          dotClass="bg-warning"
          count={counts.waiting}
          countClass="text-ink"
          label={t('counts.waiting')}
        />
        <StatTile
          dotClass="bg-success"
          count={counts.collected}
          countClass="text-success-ink"
          label={t('counts.collected')}
        />
        <StatTile
          dotClass="bg-danger"
          count={counts.noShow}
          countClass="text-danger-ink"
          label={t('counts.noShow')}
        />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border-strong/60 pt-4">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-muted">{t('day.publishedLabel')}</span>
          {closed ? (
            <>
              <StepButton
                glyph="−"
                label={t('a11y.removeBag')}
                onClick={() => setPublishDraft((n) => Math.max(1, n - 1))}
                disabled={adjust.isPending || publishDraft <= 1}
              />
              <span className="min-w-9 text-center font-display text-[26px] font-bold text-ink tabular-nums">
                {publishDraft}
              </span>
              <StepButton
                glyph="+"
                label={t('a11y.addBag')}
                onClick={() => setPublishDraft((n) => n + 1)}
                disabled={adjust.isPending}
              />
            </>
          ) : (
            <>
              <StepButton
                glyph="−"
                label={t('a11y.removeBag')}
                onClick={() => applyTotal(total - 1)}
                // Floor: the total never drops below today's committed bags
                // (reserved + collected + auto-closed + no-show) — closing the
                // day is its own action, not a stepper path.
                disabled={adjust.isPending || total - 1 < Math.max(1, counts.committed)}
              />
              <span className="min-w-9 text-center font-display text-[26px] font-bold text-ink tabular-nums">
                {total}
              </span>
              <StepButton
                glyph="+"
                label={t('a11y.addBag')}
                onClick={() => applyTotal(total + 1)}
                disabled={adjust.isPending}
              />
            </>
          )}
        </div>
        {closed ? (
          <button
            type="button"
            onClick={() => applyTotal(publishDraft)}
            disabled={adjust.isPending}
            className="rounded-[12px] bg-success-soft px-4 py-2.5 text-sm font-bold text-success-ink transition-transform hover:brightness-[0.97] active:translate-y-px disabled:opacity-50"
          >
            {t('offer.publish', { n: publishDraft })}
          </button>
        ) : confirmingClose ? (
          counts.waiting > 0 ? (
            <span className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => closeSoft()}
                disabled={adjust.isPending}
                className="rounded-[12px] border-[1.5px] border-danger/40 px-4 py-2.5 text-sm font-bold text-danger-ink transition-colors hover:bg-danger-soft active:translate-y-px disabled:opacity-50"
              >
                {t('offer.confirmCloseKeep')}
              </button>
              <button
                type="button"
                onClick={() => {
                  // A stale adjust failure (e.g. a rejected stepper change)
                  // must not greet the freshly opened reason dialog.
                  adjust.reset();
                  setCancelDialogOpen(true);
                }}
                disabled={adjust.isPending}
                className="flex items-center gap-2 rounded-[12px] bg-danger-soft px-4 py-2.5 text-sm font-bold text-danger-ink transition-transform hover:brightness-[0.97] active:translate-y-px disabled:opacity-50"
              >
                <Pause size={15} aria-hidden="true" />
                {t('offer.confirmCloseCancel', { n: counts.waiting })}
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => closeSoft()}
              disabled={adjust.isPending}
              className="flex items-center gap-2 rounded-[12px] bg-danger-soft px-4 py-2.5 text-sm font-bold text-danger-ink transition-transform hover:brightness-[0.97] active:translate-y-px disabled:opacity-50"
            >
              <Pause size={15} aria-hidden="true" />
              {t('offer.confirmClose')}
            </button>
          )
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingClose(true)}
            disabled={adjust.isPending}
            className="flex items-center gap-2 rounded-[12px] border-[1.5px] border-danger/40 px-4 py-2.5 text-sm font-bold text-danger-ink transition-colors hover:bg-danger-soft active:translate-y-px"
          >
            <Pause size={15} aria-hidden="true" />
            {t('offer.closeToday')}
          </button>
        )}
      </div>

      {adjust.isError && !cancelDialogOpen ? (
        <p role="alert" className="mt-2 text-sm text-danger-ink">
          {t(errorMessageKey(adjust.error))}
        </p>
      ) : null}

      {cancelDialogOpen ? (
        <CancelReasonDialog
          onClose={() => setCancelDialogOpen(false)}
          onConfirm={confirmCancelClose}
          pending={adjust.isPending}
          error={adjust.error}
          title={t('cancelReason.closeTitle')}
          confirmLabel={t('cancelReason.closeConfirm')}
        />
      ) : null}
    </>,
  );
}
