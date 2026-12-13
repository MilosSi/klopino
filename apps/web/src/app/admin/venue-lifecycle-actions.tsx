import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useVenueLifecycle, type VenueLifecycleAction } from '../../lib/admin-chains';
import { ApiError } from '../../lib/api-client';
import { Dialog } from '../../ui/dialog';
import { CircleXIcon, PauseIcon, PlayIcon, WarnTriangleIcon } from './icons';

/** The reason gate for destructive lifecycle actions (spec: ≥ 5 chars). */
const REASON_MIN = 5;

export interface LifecycleVenue {
  id: string;
  name: string;
  address: string;
  status: 'ONBOARDING' | 'ACTIVE' | 'SUSPENDED' | 'TERMINATED';
}

function lifecycleErrorText(error: unknown, t: (key: string) => string): string {
  if (error instanceof ApiError) {
    if (error.code === 'VENUE_TERMINATED') return t('venues.errTerminated');
    if (error.code === 'VENUE_NOT_SUSPENDED') return t('venues.errNotSuspended');
  }
  return t('venues.actionError');
}

/**
 * The 32×32 lifecycle icon actions + their modals — shared verbatim between the Lokali tab and the chain detail table.
 * Reactivation is non-destructive and fires directly (no confirmation modal);
 * suspend/terminate require a written reason. A TERMINATED venue is inert.
 */
export function VenueLifecycleActions({ venue }: { venue: LifecycleVenue }) {
  const { t } = useTranslation('admin');
  const lifecycle = useVenueLifecycle();
  const [modal, setModal] = useState<'suspend' | 'terminate' | null>(null);
  const [reason, setReason] = useState('');

  if (venue.status === 'TERMINATED') {
    return <span className="flex justify-end text-muted">—</span>;
  }

  const openModal = (kind: 'suspend' | 'terminate') => {
    setReason('');
    lifecycle.reset();
    setModal(kind);
  };
  const closeModal = () => {
    setModal(null);
  };
  const confirm = (action: VenueLifecycleAction) => {
    lifecycle.mutate(
      { venueId: venue.id, action, reason: reason.trim() },
      { onSuccess: closeModal },
    );
  };

  const reasonValid = reason.trim().length >= REASON_MIN;
  const errorText = lifecycleErrorText(lifecycle.error, t);
  const errorAlert = lifecycle.isError ? (
    <p role="alert" className="mt-3 text-sm text-danger-ink">
      {errorText}
    </p>
  ) : null;

  const footer = (confirmLabel: string, confirmClassName: string, action: VenueLifecycleAction) => (
    <div className="mt-5 flex justify-end gap-2.5">
      <button
        type="button"
        onClick={closeModal}
        className="rounded-xl border border-border-strong px-4 py-[11px] text-sm font-semibold text-muted"
      >
        {t('venues.cancel')}
      </button>
      <button
        type="button"
        disabled={!reasonValid || lifecycle.isPending}
        onClick={() => {
          confirm(action);
        }}
        className={confirmClassName}
      >
        {confirmLabel}
      </button>
    </div>
  );

  return (
    <>
      <span className="flex items-center justify-end gap-[7px]">
        {venue.status === 'SUSPENDED' ? (
          <button
            type="button"
            title={t('venues.actionReactivate')}
            aria-label={t('venues.actionReactivate')}
            onClick={() => {
              lifecycle.mutate({ venueId: venue.id, action: 'reactivate' });
            }}
            className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-success bg-success-soft text-success-ink"
          >
            <PlayIcon />
          </button>
        ) : (
          <button
            type="button"
            title={t('venues.actionSuspend')}
            aria-label={t('venues.actionSuspend')}
            onClick={() => {
              openModal('suspend');
            }}
            className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-border bg-surface text-muted"
          >
            <PauseIcon />
          </button>
        )}
        <button
          type="button"
          title={t('venues.actionTerminate')}
          aria-label={t('venues.actionTerminate')}
          onClick={() => {
            openModal('terminate');
          }}
          className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-border bg-surface text-danger-ink"
        >
          <CircleXIcon />
        </button>
      </span>
      {lifecycle.isError && modal === null ? (
        <p role="alert" className="mt-1 text-right text-xs text-danger-ink">
          {errorText}
        </p>
      ) : null}

      {/* Modal · Suspenduj lokal */}
      <Dialog
        open={modal === 'suspend'}
        onOpenChange={(next) => {
          if (!next) closeModal();
        }}
        title={t('venues.suspendTitle')}
        titleClassName="text-[21px] font-semibold"
        overlayClassName="bg-ink/45"
        contentClassName="admin-scope max-w-[508px] rounded-[20px] border-border-strong px-[26px] py-6 shadow-none"
      >
        <p className="mb-4 mt-2 text-sm leading-[1.55] text-muted">
          {`${venue.name} · ${venue.address}`}
        </p>
        <div className="flex flex-col gap-[9px] rounded-[14px] border border-border bg-bg px-4 py-3.5 text-[13.5px] text-ink">
          {(['suspendRow1', 'suspendRow2', 'suspendRow3'] as const).map((key) => (
            <div key={key} className="flex gap-[9px]">
              <span className="text-warning-ink">•</span>
              <span>
                <Trans t={t} i18nKey={`venues.${key}`} components={{ b: <b /> }} />
              </span>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-col gap-2">
          <label
            htmlFor={`suspend-reason-${venue.id}`}
            className="text-[13px] font-semibold text-muted"
          >
            {t('venues.suspendReasonLabel')}{' '}
            <span className="text-danger-ink">{t('venues.reasonRequired')}</span>
          </label>
          <textarea
            id={`suspend-reason-${venue.id}`}
            rows={3}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
            }}
            placeholder={t('venues.suspendReasonPlaceholder')}
            className="resize-none rounded-xl border border-border-strong bg-surface px-[13px] py-[11px] font-sans text-sm text-ink"
          />
        </div>
        {errorAlert}
        {footer(
          t('venues.suspendConfirm'),
          'rounded-xl bg-warning-ink px-[18px] py-[11px] text-sm font-bold text-white disabled:opacity-50',
          'suspend',
        )}
      </Dialog>

      {/* Modal · Raskini ugovor */}
      <Dialog
        open={modal === 'terminate'}
        onOpenChange={(next) => {
          if (!next) closeModal();
        }}
        title={t('venues.terminateTitle')}
        titleClassName="text-[21px] font-semibold text-danger-ink"
        icon={<WarnTriangleIcon className="shrink-0 text-danger-ink" />}
        overlayClassName="bg-ink/45"
        contentClassName="admin-scope max-w-[508px] rounded-[20px] border-danger px-[26px] py-6 shadow-none"
      >
        <p className="mb-4 mt-2.5 text-sm leading-[1.55] text-muted">
          {`${venue.name} · ${venue.address}`}
        </p>
        <div className="flex flex-col gap-[9px] rounded-[14px] border border-danger bg-danger-soft px-4 py-3.5 text-[13.5px] text-danger-ink">
          {(['terminateRow1', 'terminateRow2', 'terminateRow3', 'terminateRow4'] as const).map(
            (key) => (
              <div key={key} className="flex gap-[9px]">
                <span>•</span>
                <span>
                  <Trans t={t} i18nKey={`venues.${key}`} components={{ b: <b /> }} />
                </span>
              </div>
            ),
          )}
        </div>
        <div className="mt-4 flex flex-col gap-2">
          <label
            htmlFor={`terminate-reason-${venue.id}`}
            className="text-[13px] font-semibold text-muted"
          >
            {t('venues.terminateReasonLabel')}{' '}
            <span className="text-danger-ink">{t('venues.reasonRequired')}</span>
          </label>
          <textarea
            id={`terminate-reason-${venue.id}`}
            rows={3}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
            }}
            placeholder={t('venues.terminateReasonPlaceholder')}
            className="resize-none rounded-xl border border-border-strong bg-surface px-[13px] py-[11px] font-sans text-sm text-ink"
          />
        </div>
        {errorAlert}
        {footer(
          t('venues.terminateConfirm'),
          'rounded-xl bg-danger px-[18px] py-[11px] text-sm font-bold text-white disabled:opacity-50',
          'terminate',
        )}
      </Dialog>
    </>
  );
}
