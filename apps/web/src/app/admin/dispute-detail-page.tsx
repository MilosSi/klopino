import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { ApiError } from '../../lib/api-client';
import {
  useAdminDisputeDetail,
  useOverrideDispute,
  useResolveDispute,
  type DisputeFilter,
} from '../../lib/admin-overview';
import { cn } from '../../lib/cn';
import {
  EM_DASH,
  formatDate,
  formatPercentFixed,
  formatPrice,
  formatTime,
  formatWindow,
  localeTag,
} from '../../lib/format';
import { Dialog } from '../../ui/dialog';
import { formatSlaDuration, slaInfo, useNow } from './dispute-sla';
import { CardLabel, ConsequenceRow, Field, PhotoBox } from './dispute-detail-cards';
import { DisputeStatusPill } from './disputes-page';
import { CheckIcon, ChevronLeftIcon, ClockIcon, VenuesIcon, WarnTriangleIcon } from './icons';

/** `2026-07` → „jul 2026." — the invoice month per active locale. */
function periodLabel(period: string, language: string): string {
  const parsed = new Date(`${period}-01T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return period;
  return new Intl.DateTimeFormat(localeTag(language), {
    month: 'long',
    year: 'numeric',
  }).format(parsed);
}

type Decision = 'buyer' | 'venue';
type ModalKind = Decision | 'override';
/** The contract's mandatory-reason minimum (`disputeOverrideRequestSchema`). */
const OVERRIDE_REASON_MIN = 5;

/**
 * Sporovi — dispute detail: reservation context, the
 * buyer's evidence (photos + QR check + description), the decision panel with
 * confirm modals, and venue history. Resolved disputes render read-only.
 */
export function AdminDisputeDetailPage() {
  const { t, i18n } = useTranslation('admin');
  const tag = localeTag(i18n.language);
  const { id = '' } = useParams();
  const [searchParams] = useSearchParams();
  const filter: DisputeFilter = searchParams.get('filter') === 'all' ? 'all' : 'open';
  const detail = useAdminDisputeDetail(id);
  const resolve = useResolveDispute(id);
  const override = useOverrideDispute(id);
  const now = useNow();
  const [modal, setModal] = useState<ModalKind | null>(null);
  const [overrideReason, setOverrideReason] = useState('');

  const closeModal = () => {
    setModal(null);
    setOverrideReason('');
    resolve.reset();
    override.reset();
  };

  const breadcrumb = (
    <Link
      to={`/admin/disputes?filter=${filter}`}
      className="mb-3.5 inline-flex items-center gap-2 text-[13.5px] font-semibold text-muted"
    >
      <ChevronLeftIcon />
      {t('disputes.back')}
    </Link>
  );

  if (detail.isPending) {
    return (
      <>
        {breadcrumb}
        <p className="text-muted">{t('shell.loading')}</p>
      </>
    );
  }
  if (detail.isError || !detail.data) {
    return (
      <>
        {breadcrumb}
        <p role="alert" className="text-danger-ink">
          {t('disputes.detailError')}
        </p>
      </>
    );
  }

  const d = detail.data;
  const isOpen = d.status === 'OPEN';
  const venueLine = `${d.venue.name} — ${d.venue.address}`;
  const sla = isOpen && d.decisionDeadlineUtc ? slaInfo(d.decisionDeadlineUtc, now) : null;
  const rate = d.venueHistory.noShowRate30d;
  const buyerFavour = d.status === 'RESOLVED_BUYER' || d.status === 'AUTO_RESOLVED_BUYER';

  const resolveErrorText =
    resolve.error instanceof ApiError && resolve.error.code === 'DISPUTE_NOT_OPEN'
      ? t('disputes.alreadyResolved')
      : t('disputes.resolveError');

  /* Override direction is DERIVED, never chosen: buyer-favour outcomes flip to
     the venue, the venue outcome flips to the buyer. */
  const overrideTo = d.status === 'RESOLVED_VENUE' ? 'BUYER' : 'VENUE';
  const overrideNewStatus = overrideTo === 'BUYER' ? 'RESOLVED_BUYER' : 'RESOLVED_VENUE';
  const overrideReasonValid = overrideReason.trim().length >= OVERRIDE_REASON_MIN;

  const overrideErrorText =
    override.error instanceof ApiError && override.error.code === 'DISPUTE_ALREADY_OVERRIDDEN'
      ? t('disputes.override.errAlreadyOverridden')
      : override.error instanceof ApiError &&
          override.error.code === 'DISPUTE_OVERRIDE_SAME_OUTCOME'
        ? t('disputes.override.errSameOutcome')
        : override.error instanceof ApiError && override.error.code === 'DISPUTE_NOT_RESOLVED'
          ? t('disputes.override.errNotResolved')
          : t('disputes.override.error');

  const confirmOverride = () => {
    override.mutate({ to: overrideTo, reason: overrideReason.trim() }, { onSuccess: closeModal });
  };

  const confirm = (decision: Decision) => {
    resolve.mutate({ decision }, { onSuccess: closeModal });
  };

  const modalFooter = (decision: Decision) => (
    <>
      {resolve.isError ? (
        <p role="alert" className="mt-3 text-sm text-danger-ink">
          {resolveErrorText}
        </p>
      ) : null}
      <div className="mt-5 flex justify-end gap-2.5">
        <button
          type="button"
          onClick={closeModal}
          className="rounded-xl border border-border-strong px-4 py-[11px] text-sm font-semibold text-muted"
        >
          {t('disputes.modalCancel')}
        </button>
        <button
          type="button"
          disabled={resolve.isPending}
          onClick={() => {
            confirm(decision);
          }}
          className="rounded-xl bg-primary-strong px-[18px] py-[11px] text-sm font-bold text-on-primary disabled:opacity-50"
        >
          {t('disputes.modalConfirm')}
        </button>
      </div>
    </>
  );

  const codeSpan = <span className="font-mono font-bold text-primary-text" />;

  return (
    <>
      {breadcrumb}

      {/* Header: Spor + mono code + status pill; SLA pill right. */}
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-[28px] font-semibold tracking-[-0.01em] text-ink">
              {t('disputes.detailTitle')}{' '}
              <span
                className={cn(
                  'font-mono text-[22px] font-bold',
                  isOpen ? 'text-primary-text' : 'text-muted',
                )}
              >
                {d.code}
              </span>
            </h1>
            <DisputeStatusPill status={d.status} className="px-[11px] py-1 text-[12.5px]" />
          </div>
          <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.1em] text-muted">
            {t('disputes.reportedAt', {
              date: formatDate(d.openedAt, i18n.language),
              time: formatTime(d.openedAt, i18n.language),
            })}
          </p>
        </div>
        {sla ? (
          <span
            className={cn(
              'inline-flex items-center gap-[7px] rounded-full px-[13px] py-[7px] text-[13px] font-bold tabular-nums',
              sla.kind === 'overdue' && 'bg-danger-soft text-danger-ink',
              sla.kind === 'warning' && 'bg-warning-soft text-warning-ink',
              sla.kind === 'neutral' && 'border border-border bg-surface-2 text-muted',
            )}
          >
            <ClockIcon />
            {sla.kind === 'overdue'
              ? t('disputes.slaHeaderOverdue', { dur: formatSlaDuration(sla.minutes, t) })
              : t('disputes.slaHeaderRemaining', { dur: formatSlaDuration(sla.minutes, t) })}
          </span>
        ) : null}
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_372px]">
        {/* LEFT column */}
        <div className="flex min-w-0 flex-col gap-4">
          {/* Kontekst rezervacije */}
          <section className="rounded-[18px] border border-border bg-surface px-5 py-[18px]">
            <CardLabel>{t('disputes.contextTitle')}</CardLabel>
            <div className="mt-3.5 grid grid-cols-2 gap-x-5 gap-y-3.5 text-sm sm:grid-cols-3">
              <Field label={t('disputes.ctxVenue')}>{venueLine}</Field>
              <Field label={t('disputes.ctxChain')}>{d.venue.chainName}</Field>
              <Field label={t('disputes.ctxReservationCode')} valueClassName="font-mono font-bold">
                {`RZ-${d.reservationCode}`}
              </Field>
              <Field label={t('disputes.ctxDate')}>
                {formatDate(new Date(`${d.reservationDate}T00:00:00`), i18n.language)}
              </Field>
              <Field label={t('disputes.ctxWindow')} valueClassName="tabular-nums">
                {formatWindow(d.suf.windowStartUtc, d.suf.windowEndUtc, i18n.language)}
              </Field>
              <Field label={t('disputes.ctxPrice')} valueClassName="tabular-nums">
                {formatPrice(d.suf.price, i18n.language)}
              </Field>
              <Field label={t('disputes.ctxBuyer')}>{d.buyer.name}</Field>
              <Field label={t('disputes.ctxPhone')} valueClassName="font-mono">
                {d.buyer.phoneMasked}
              </Field>
              <Field label={t('disputes.ctxMarked')} valueClassName="text-danger-ink">
                {t('disputes.ctxMarkedValue')}
              </Field>
            </div>
          </section>

          {/* Dokaz kupca */}
          <section className="rounded-[18px] border border-border bg-surface px-5 py-[18px]">
            <div className="mb-3.5 flex items-center justify-between gap-3">
              <CardLabel>{t('disputes.evidenceTitle')}</CardLabel>
              <span className="text-[12.5px] text-muted">{t('disputes.evidenceHint')}</span>
            </div>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <PhotoBox
                url={d.receiptPhotoUrl}
                placeholder={t('disputes.receiptPlaceholder')}
                caption={t('disputes.receiptCaption')}
                chip={t('disputes.receiptChip')}
                chipTone="danger"
                zoomLabel={t('disputes.zoomAria')}
              />
              <PhotoBox
                url={d.bagPhotoUrl}
                placeholder={t('disputes.bagPlaceholder')}
                caption={t('disputes.bagCaption')}
                chip={t('disputes.bagChip')}
                chipTone="neutral"
                zoomLabel={t('disputes.zoomAria')}
              />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3.5 rounded-[13px] border border-border-strong bg-bg px-[15px] py-[13px]">
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold text-ink">{t('disputes.qrTitle')}</p>
                <p className="mt-[3px] font-mono text-[11.5px] text-muted">
                  {t('disputes.qrPib', { pib: d.suf.pib })}
                </p>
              </div>
              <a
                href="https://suf.purs.gov.rs"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-[11px] border border-primary-strong px-3.5 py-[9px] text-[13.5px] font-bold text-primary-text"
              >
                {t('disputes.qrLink')}
              </a>
            </div>
          </section>

          {/* Kupčev opis */}
          <section className="rounded-[18px] border border-border bg-surface px-5 py-[18px]">
            <CardLabel>{t('disputes.descriptionTitle')}</CardLabel>
            <p className="mt-2.5 text-[15px] leading-[1.6] text-ink">
              {d.buyerDescription === null ? (
                <span className="text-muted">{EM_DASH}</span>
              ) : (
                `${t('disputes.quoteOpen')}${d.buyerDescription}${t('disputes.quoteClose')}`
              )}
            </p>
            <div className="mt-3.5 flex flex-wrap items-center gap-2.5 border-t border-border pt-3.5 text-[13px] text-muted">
              <span>
                {t('disputes.memberSince', {
                  name: d.buyer.name,
                  date: formatDate(d.buyer.memberSince, i18n.language),
                })}
              </span>
              <span className="opacity-40">·</span>
              <span>{t('disputes.strikes', { count: d.buyer.activeStrikes })}</span>
              <span className="opacity-40">·</span>
              <span>{t('disputes.lostDisputes', { count: d.buyer.lostDisputes })}</span>
            </div>
          </section>
        </div>

        {/* RIGHT column */}
        <div className="flex flex-col gap-4">
          {isOpen ? (
            <section className="rounded-[18px] border border-border bg-surface px-5 py-[18px]">
              <CardLabel>{t('disputes.decisionTitle')}</CardLabel>
              <p className="mb-4 mt-2.5 text-[13.5px] leading-normal text-muted">
                {t('disputes.decisionIntro')}
              </p>
              <button
                type="button"
                onClick={() => {
                  setModal('buyer');
                }}
                className="flex w-full items-center justify-center gap-[9px] rounded-[13px] bg-primary-strong px-4 py-[13px] text-[14.5px] font-bold text-on-primary"
              >
                <CheckIcon />
                {t('disputes.decideBuyer')}
              </button>
              <p className="mb-[18px] mt-[9px] text-[12.5px] leading-normal text-muted">
                {t('disputes.decideBuyerCaption')}
              </p>
              <button
                type="button"
                onClick={() => {
                  setModal('venue');
                }}
                className="flex w-full items-center justify-center gap-[9px] rounded-[13px] border border-border-strong bg-surface px-4 py-[13px] text-[14.5px] font-bold text-ink"
              >
                <VenuesIcon size={17} strokeWidth={2.2} />
                {t('disputes.decideVenue')}
              </button>
              <p className="mt-[9px] text-[12.5px] leading-normal text-muted">
                {t('disputes.decideVenueCaption')}
              </p>
            </section>
          ) : (
            /* Read-only resolution card. resolvedBy is a
               userId, not a display name — the sub renders date/time + notes
               only, never the raw id. */
            <section className="rounded-[18px] border border-border bg-surface px-5 py-[18px]">
              <div className="flex items-center justify-between gap-3.5">
                <DisputeStatusPill status={d.status} />
                {d.override === null ? (
                  /* One override is allowed — the danger action
                     replaces the mono „bez daljih akcija". */
                  <button
                    type="button"
                    onClick={() => {
                      setModal('override');
                    }}
                    className="rounded-[11px] border border-border-strong px-3 py-[9px] text-[13.5px] font-semibold text-danger-ink"
                  >
                    {t('disputes.override.action')}
                  </button>
                ) : (
                  <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
                    {t('disputes.noFurtherActions')}
                  </span>
                )}
              </div>
              <div
                className={cn(
                  'mt-4 rounded-[14px] border px-4 py-3.5',
                  d.status === 'RESOLVED_BUYER' && 'border-success bg-success-soft',
                  d.status === 'RESOLVED_VENUE' && 'border-border bg-surface-2',
                  d.status === 'AUTO_RESOLVED_BUYER' && 'border-accent bg-accent-soft',
                )}
              >
                <p
                  className={cn(
                    'text-sm font-bold',
                    d.status === 'RESOLVED_BUYER' && 'text-success-ink',
                    d.status === 'RESOLVED_VENUE' && 'text-ink',
                    d.status === 'AUTO_RESOLVED_BUYER' && 'text-accent-ink',
                  )}
                >
                  {d.status === 'RESOLVED_BUYER'
                    ? t('disputes.resolvedBuyerBanner')
                    : d.status === 'RESOLVED_VENUE'
                      ? t('disputes.resolvedVenueBanner')
                      : t('disputes.resolvedAutoBanner')}
                </p>
                {d.resolvedAt || d.notes ? (
                  <p
                    className={cn(
                      'mt-1 text-[13px] opacity-90',
                      d.status === 'RESOLVED_BUYER' && 'text-success-ink',
                      d.status === 'RESOLVED_VENUE' && 'text-muted',
                      d.status === 'AUTO_RESOLVED_BUYER' && 'text-accent-ink',
                    )}
                  >
                    {[
                      d.resolvedAt
                        ? d.resolvedByName !== null
                          ? t('disputes.resolvedByLine', {
                              name: d.resolvedByName,
                              date: formatDate(d.resolvedAt, i18n.language),
                              time: formatTime(d.resolvedAt, i18n.language),
                            })
                          : t('disputes.resolvedAtLine', {
                              date: formatDate(d.resolvedAt, i18n.language),
                              time: formatTime(d.resolvedAt, i18n.language),
                            })
                        : null,
                      d.notes,
                    ]
                      .filter((part) => part !== null)
                      .join(' · ')}
                  </p>
                ) : null}
              </div>
              <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-3 text-[13.5px] sm:grid-cols-2">
                <Field label={t('disputes.ctxVenue')}>{venueLine}</Field>
                <Field label={t('disputes.ctxBuyer')}>{d.buyer.name}</Field>
                {buyerFavour ? (
                  <Field label={t('disputes.resolvedFeeLabel')} valueClassName="tabular-nums">
                    {/* A trial venue pays nothing — say so instead of the fee. */}
                    {d.billing.waived
                      ? t('disputes.resolvedFeeWaived')
                      : t('disputes.resolvedFeeValue', {
                          fee: formatPrice(d.billing.bagFee, i18n.language),
                          period: periodLabel(d.billing.period, i18n.language),
                        })}
                  </Field>
                ) : null}
                <Field label={t('disputes.resolvedStrikeLabel')}>
                  {buyerFavour
                    ? t('disputes.resolvedStrikeRemoved')
                    : t('disputes.resolvedStrikeKept')}
                </Field>
              </div>
              {d.override !== null ? (
                /* The audit note of the one-and-only override: when, why, and
                   what the original outcome was (label via disputeStatus.*). */
                <div className="mt-4 border-t border-border pt-3.5">
                  <p className="font-mono text-[10.5px] uppercase tracking-[0.09em] text-muted">
                    {`${t('disputes.override.notedLabel')} · ${formatDate(d.override.overriddenAt, i18n.language)}`}
                  </p>
                  <p className="mt-1.5 text-[13px] leading-normal text-muted">
                    {d.override.reason}
                  </p>
                  <p className="mt-1 text-[13px] text-muted">
                    {t('disputes.override.original', {
                      status: t(`disputeStatus.${d.override.statusBeforeOverride}`),
                    })}
                  </p>
                </div>
              ) : null}
            </section>
          )}

          {/* Istorija lokala */}
          <section className="rounded-[18px] border border-border bg-surface px-5 py-[18px]">
            <CardLabel>{t('disputes.historyTitle')}</CardLabel>
            <div className="mt-3 flex flex-col gap-2.5 text-[13.5px]">
              <div className="flex justify-between gap-2.5">
                <span className="text-muted">{t('disputes.historyNoShow')}</span>
                {rate === null ? (
                  <span className="font-semibold text-muted">{EM_DASH}</span>
                ) : (
                  <span
                    className={cn(
                      'tabular-nums',
                      d.venueHistory.noShowFlagged
                        ? 'font-bold text-danger-ink'
                        : 'font-semibold text-ink',
                    )}
                  >
                    {formatPercentFixed(rate, i18n.language)}
                  </span>
                )}
              </div>
              <div className="flex justify-between gap-2.5">
                <span className="text-muted">{t('disputes.historyOpen')}</span>
                <span className="font-semibold tabular-nums text-ink">
                  {d.venueHistory.disputesOpen}
                </span>
              </div>
              <div className="flex justify-between gap-2.5">
                <span className="text-muted">{t('disputes.historyProven')}</span>
                <span
                  className={cn(
                    'tabular-nums',
                    d.venueHistory.disputesProvenFalse > 0
                      ? 'font-bold text-danger-ink'
                      : 'font-semibold text-ink',
                  )}
                >
                  {`${d.venueHistory.disputesProvenFalse} / ${d.venueHistory.terminationThreshold}`}
                </span>
              </div>
              <div className="flex justify-between gap-2.5">
                <span className="text-muted">{t('disputes.historyScore')}</span>
                {d.venueHistory.reliabilityScore === null ? (
                  <span className="font-semibold text-muted">{EM_DASH}</span>
                ) : (
                  <span className="font-semibold tabular-nums text-ink">
                    {new Intl.NumberFormat(tag, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    }).format(d.venueHistory.reliabilityScore)}
                  </span>
                )}
              </div>
            </div>
            {d.venueHistory.disputesProvenFalse === d.venueHistory.terminationThreshold - 1 ? (
              <div className="mt-3.5 rounded-xl bg-danger-soft px-[13px] py-[11px] text-[12.5px] leading-normal text-danger-ink">
                {t('disputes.terminationNote', { chain: d.venue.chainName })}
              </div>
            ) : null}
          </section>
        </div>
      </div>

      {/* Modal · U korist kupca */}
      <Dialog
        open={modal === 'buyer'}
        onOpenChange={(next) => {
          if (!next) closeModal();
        }}
        title={t('disputes.modalBuyerTitle')}
        titleClassName="text-[21px] font-semibold"
        overlayClassName="bg-ink/45"
        contentClassName="admin-scope max-w-[508px] rounded-[20px] border-border-strong px-[26px] py-6 shadow-none"
      >
        <p className="mb-4 mt-2 text-sm leading-[1.55] text-muted">
          <Trans
            t={t}
            i18nKey="disputes.modalBuyerSub"
            values={{
              code: d.code,
              venue: d.venue.name,
              address: d.venue.address,
              buyer: d.buyer.name,
            }}
            components={{ code: codeSpan }}
          />
        </p>
        <div className="flex flex-col gap-[9px] rounded-[14px] border border-border bg-bg px-4 py-3.5 text-[13.5px] text-ink">
          <ConsequenceRow mark="✓" markClassName="text-success-ink">
            <Trans t={t} i18nKey="disputes.modalBuyerRow1" components={{ b: <b /> }} />
          </ConsequenceRow>
          <ConsequenceRow mark="✓" markClassName="text-success-ink">
            {/* While in trial the fee is silenced — the consequence row
                must not promise a charge that will never be booked. */}
            {d.billing.waived ? (
              <Trans t={t} i18nKey="disputes.modalBuyerRow2Waived" components={{ b: <b /> }} />
            ) : (
              <Trans
                t={t}
                i18nKey="disputes.modalBuyerRow2"
                values={{
                  fee: formatPrice(d.billing.bagFee, i18n.language),
                  period: periodLabel(d.billing.period, i18n.language),
                }}
                components={{ b: <b /> }}
              />
            )}
          </ConsequenceRow>
          <ConsequenceRow mark="✓" markClassName="text-success-ink">
            <Trans t={t} i18nKey="disputes.modalBuyerRow3" components={{ b: <b /> }} />
          </ConsequenceRow>
          <ConsequenceRow mark="!" markClassName="text-danger-ink">
            <Trans t={t} i18nKey="disputes.modalBuyerRow4" components={{ b: <b /> }} />
          </ConsequenceRow>
        </div>
        {modalFooter('buyer')}
      </Dialog>

      {/* Modal · U korist lokala */}
      <Dialog
        open={modal === 'venue'}
        onOpenChange={(next) => {
          if (!next) closeModal();
        }}
        title={t('disputes.modalVenueTitle')}
        titleClassName="text-[21px] font-semibold"
        overlayClassName="bg-ink/45"
        contentClassName="admin-scope max-w-[508px] rounded-[20px] border-border-strong px-[26px] py-6 shadow-none"
      >
        <p className="mb-4 mt-2 text-sm leading-[1.55] text-muted">
          <Trans
            t={t}
            i18nKey="disputes.modalVenueSub"
            values={{ code: d.code }}
            components={{ code: codeSpan }}
          />
        </p>
        <div className="flex flex-col gap-[9px] rounded-[14px] border border-border bg-bg px-4 py-3.5 text-[13.5px] text-ink">
          <ConsequenceRow mark="•" markClassName="text-muted">
            <Trans t={t} i18nKey="disputes.modalVenueRow1" components={{ b: <b /> }} />
          </ConsequenceRow>
          <ConsequenceRow mark="•" markClassName="text-muted">
            <Trans t={t} i18nKey="disputes.modalVenueRow2" components={{ b: <b /> }} />
          </ConsequenceRow>
          {d.venueHistory.noShowFlagged ? (
            <ConsequenceRow mark="•" markClassName="text-muted">
              <Trans
                t={t}
                i18nKey="disputes.modalVenueRow3"
                values={{ rate: formatPercentFixed(rate, i18n.language) }}
                components={{ b: <b /> }}
              />
            </ConsequenceRow>
          ) : null}
          <ConsequenceRow mark="•" markClassName="text-muted">
            <Trans t={t} i18nKey="disputes.modalVenueRow4" components={{ b: <b /> }} />
          </ConsequenceRow>
        </div>
        {modalFooter('venue')}
      </Dialog>

      {/* Modal · Promeni odluku — assembled from the danger
          modal (mockup 2053–2077, no preset-reason dropdown) with the decision
          modals' consequence-list pattern in reversal wording. */}
      {!isOpen ? (
        <Dialog
          open={modal === 'override'}
          onOpenChange={(next) => {
            if (!next) closeModal();
          }}
          title={t('disputes.override.title')}
          titleClassName="text-[21px] font-semibold text-danger-ink"
          icon={<WarnTriangleIcon className="shrink-0 text-danger-ink" />}
          overlayClassName="bg-ink/45"
          contentClassName="admin-scope max-w-[508px] rounded-[20px] border-danger px-[26px] py-6 shadow-none"
        >
          <p className="mb-4 mt-2.5 text-sm leading-[1.55] text-muted">
            <Trans
              t={t}
              i18nKey="disputes.override.sub"
              values={{
                code: d.code,
                from: t(`disputeStatus.${d.status}`),
                to: t(`disputeStatus.${overrideNewStatus}`),
              }}
              components={{ code: codeSpan }}
            />
          </p>
          <div className="flex flex-col gap-[9px] rounded-[14px] border border-danger bg-danger-soft px-4 py-3.5 text-[13.5px] text-danger-ink">
            {overrideTo === 'VENUE' ? (
              <>
                <ConsequenceRow mark="•" markClassName="text-danger-ink">
                  <Trans t={t} i18nKey="disputes.override.toVenueRow1" components={{ b: <b /> }} />
                </ConsequenceRow>
                <ConsequenceRow mark="•" markClassName="text-danger-ink">
                  <Trans t={t} i18nKey="disputes.override.toVenueRow2" components={{ b: <b /> }} />
                </ConsequenceRow>
                <ConsequenceRow mark="•" markClassName="text-danger-ink">
                  <Trans t={t} i18nKey="disputes.override.toVenueRow3" components={{ b: <b /> }} />
                </ConsequenceRow>
                <ConsequenceRow mark="•" markClassName="text-danger-ink">
                  <Trans t={t} i18nKey="disputes.override.toVenueRow4" components={{ b: <b /> }} />
                </ConsequenceRow>
              </>
            ) : (
              <>
                <ConsequenceRow mark="•" markClassName="text-danger-ink">
                  {/* Same trial rule as the resolve modal. */}
                  {d.billing.waived ? (
                    <Trans
                      t={t}
                      i18nKey="disputes.override.toBuyerRow1Waived"
                      components={{ b: <b /> }}
                    />
                  ) : (
                    <Trans
                      t={t}
                      i18nKey="disputes.override.toBuyerRow1"
                      values={{ fee: formatPrice(d.billing.bagFee, i18n.language) }}
                      components={{ b: <b /> }}
                    />
                  )}
                </ConsequenceRow>
                <ConsequenceRow mark="•" markClassName="text-danger-ink">
                  <Trans t={t} i18nKey="disputes.override.toBuyerRow2" components={{ b: <b /> }} />
                </ConsequenceRow>
                <ConsequenceRow mark="•" markClassName="text-danger-ink">
                  <Trans t={t} i18nKey="disputes.override.toBuyerRow3" components={{ b: <b /> }} />
                </ConsequenceRow>
                <ConsequenceRow mark="•" markClassName="text-danger-ink">
                  <Trans t={t} i18nKey="disputes.override.toBuyerRow4" components={{ b: <b /> }} />
                </ConsequenceRow>
              </>
            )}
            <ConsequenceRow mark="•" markClassName="text-danger-ink">
              <Trans t={t} i18nKey="disputes.override.finalRow" components={{ b: <b /> }} />
            </ConsequenceRow>
          </div>
          <div className="mt-4 flex flex-col gap-2">
            <label htmlFor="override-reason" className="text-[13px] font-semibold text-muted">
              {t('disputes.override.reasonLabel')}{' '}
              <span className="text-danger-ink">{t('disputes.override.reasonRequired')}</span>
            </label>
            <textarea
              id="override-reason"
              rows={3}
              value={overrideReason}
              onChange={(event) => {
                setOverrideReason(event.target.value);
              }}
              placeholder={t('disputes.override.reasonPlaceholder')}
              className="resize-none rounded-xl border border-border-strong bg-surface px-[13px] py-[11px] font-sans text-sm text-ink"
            />
          </div>
          {override.isError ? (
            <p role="alert" className="mt-3 text-sm text-danger-ink">
              {overrideErrorText}
            </p>
          ) : null}
          <div className="mt-5 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={closeModal}
              className="rounded-xl border border-border-strong px-4 py-[11px] text-sm font-semibold text-muted"
            >
              {t('disputes.modalCancel')}
            </button>
            <button
              type="button"
              disabled={!overrideReasonValid || override.isPending}
              onClick={confirmOverride}
              className="rounded-xl bg-danger px-[18px] py-[11px] text-sm font-bold text-white disabled:opacity-50"
            >
              {t('disputes.override.confirm')}
            </button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
