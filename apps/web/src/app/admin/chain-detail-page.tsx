import type { AdminChainDetail, ChainFeeModelFields } from '@so/contracts';
import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useLocation, useParams } from 'react-router';
import {
  CHAIN_LOGO_ACCEPT,
  useAdminChainDetail,
  useChainOwnerMail,
  useTerminateChain,
  useUpdateChainLogo,
} from '../../lib/admin-chains';
import { ApiError } from '../../lib/api-client';
import { cn } from '../../lib/cn';
import { formatBagFee, formatPercentBpNumber } from '../../lib/bag-fee';
import {
  CURRENCY_UNIT,
  EM_DASH,
  formatDate,
  formatNumber,
  formatPercentFixed,
  formatPrice,
} from '../../lib/format';
import { Badge } from '../../ui/badge';
import { Dialog } from '../../ui/dialog';
import { KpiCard } from './chain-kpi-card';
import { periodLabel, periodStart } from './chain-period';
import { PricingDialog } from './chain-pricing-dialog';
import { TrialDialog } from './chain-trial-dialog';
import { DataTable, type DataTableColumn } from '../../ui/table';
import { EditChainDialog } from './edit-chain-dialog';
import { ChevronLeftIcon, FlagIcon, VenuesIcon, WarnTriangleIcon } from './icons';
import { VenueLifecycleActions } from './venue-lifecycle-actions';
import { RateCell, VenueStatusPill } from './venues-page';

/** The reason gate for the chain raskid (spec: ≥ 5 chars). */
const REASON_MIN = 5;

type ChainVenue = AdminChainDetail['venues'][number];

/**
 * The pricing card's bag-fee headline: big number + small unit (`80 RSD` or
 * `12,5 %`) — the unit is styled separately, so this is NOT `formatBagFee`.
 */
function BagFeeHeadline({ fields, language }: { fields: ChainFeeModelFields; language: string }) {
  const isPercent = fields.feeModel === 'PERCENT';
  const value = isPercent
    ? fields.bagFeePercentBp === null
      ? EM_DASH
      : formatPercentBpNumber(fields.bagFeePercentBp, language)
    : fields.bagFee === null
      ? EM_DASH
      : formatNumber(fields.bagFee, language);
  return (
    <p className="mt-[3px] font-display text-xl font-bold tabular-nums text-ink">
      {value}{' '}
      <span className="text-[13px] font-semibold text-muted">
        {isPercent ? '%' : CURRENCY_UNIT}
      </span>
    </p>
  );
}

/**
 * Detalj lanca: the admin chain workspace.
 * KPI + red-flag banner, the venues table with the „Ukupno lanac" totals row
 * (shared lifecycle actions), effective-dated cenovnik, the owner card with
 * the invite/reset mail actions, and the chain-wide termination.
 */
export function AdminChainDetailPage() {
  const { t, i18n } = useTranslation('admin');
  const { id = '' } = useParams();
  const location = useLocation();
  const detail = useAdminChainDetail(id);
  const terminate = useTerminateChain(id);
  const ownerMail = useChainOwnerMail(id);
  const logo = useUpdateChainLogo(id);
  // Handed over by the Novi lanac dialog when the post-create upload failed.
  const logoUploadFailed =
    (location.state as { logoUploadFailed?: boolean } | null)?.logoUploadFailed === true;

  const [pricingOpen, setPricingOpen] = useState(false);
  const [trialOpen, setTrialOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [terminateOpen, setTerminateOpen] = useState(false);
  const [terminateReason, setTerminateReason] = useState('');
  const [mailSent, setMailSent] = useState(false);

  const back = (
    <Link
      to="/admin/venues?tab=chains"
      className="mb-3.5 inline-flex items-center gap-2 text-[13.5px] font-semibold text-muted"
    >
      <ChevronLeftIcon />
      {t('chainDetail.back')}
    </Link>
  );

  if (detail.isPending) {
    return (
      <>
        {back}
        <p className="text-muted">{t('shell.loading')}</p>
      </>
    );
  }
  if (detail.isError || !detail.data) {
    return (
      <>
        {back}
        <p role="alert" className="text-danger-ink">
          {t('chainDetail.error')}
        </p>
      </>
    );
  }

  const d = detail.data;
  const { kpi, redFlag, pricing, owner } = d;
  const venueTotal =
    kpi.venueCounts.ACTIVE +
    kpi.venueCounts.ONBOARDING +
    kpi.venueCounts.SUSPENDED +
    kpi.venueCounts.TERMINATED;
  const breakdown = [
    { count: kpi.venueCounts.ACTIVE, key: 'chainDetail.activeCount' },
    { count: kpi.venueCounts.ONBOARDING, key: 'chainDetail.onboardingCount' },
    { count: kpi.venueCounts.SUSPENDED, key: 'chainDetail.suspendedCount' },
  ]
    .filter((part) => part.count > 0)
    .map((part) => t(part.key, { count: part.count }))
    .join(' · ');
  const rateDanger = d.redFlag.above25;
  const period = kpi.currentPeriod;

  // The read-only trial line: „30 dana · besplatno do 1.1.2027. · od
  // prve objave"; trialDays 0 with no fixed date reads „bez probnog perioda".
  const trialParts: string[] = [];
  if (d.trial.trialDays > 0) {
    trialParts.push(t('chainDetail.trialDays', { count: d.trial.trialDays }));
  }
  if (d.trial.trialUntil !== null) {
    trialParts.push(
      t('chainDetail.trialUntil', { date: formatDate(d.trial.trialUntil, i18n.language) }),
    );
  }
  const trialLine =
    trialParts.length === 0
      ? t('chainDetail.trialNone')
      : [
          ...trialParts,
          t(
            d.trial.trialStartMode === 'FIRST_PUBLISH'
              ? 'chainDetail.trialModeFirstPublish'
              : 'chainDetail.trialModeActivation',
          ),
        ].join(' · ');

  const sendMail = (kind: 'resend-invite' | 'send-password-reset') => {
    setMailSent(false);
    ownerMail.mutate({ kind }, { onSuccess: () => setMailSent(true) });
  };
  const mailErrorText =
    ownerMail.error instanceof ApiError && ownerMail.error.code === 'OWNER_ALREADY_ACTIVE'
      ? t('chainDetail.errOwnerActive')
      : t('chainDetail.mailError');

  const resendInviteButton = (
    <button
      type="button"
      onClick={() => {
        sendMail('resend-invite');
      }}
      disabled={ownerMail.isPending}
      className="inline-flex items-center gap-2 rounded-xl border border-primary-strong px-4 py-2.5 text-[13.5px] font-bold text-primary-text disabled:opacity-50"
    >
      {t('chainDetail.resendInvite')}
    </button>
  );

  /* Logo actions: the label-as-button opens the native picker; the
     picked file rides the shared pipeline, „Ukloni logo" PATCHes null. */
  const logoActions = (
    <>
      <label
        htmlFor="chain-logo-file"
        className="cursor-pointer rounded-[11px] border border-border-strong px-3.5 py-[9px] text-[13.5px] font-semibold text-muted"
      >
        {t('chainDetail.changeLogo')}
      </label>
      <input
        id="chain-logo-file"
        type="file"
        accept={CHAIN_LOGO_ACCEPT}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) logo.mutate({ file });
          event.target.value = '';
        }}
      />
      {d.chain.logoUrl !== null ? (
        <button
          type="button"
          onClick={() => {
            logo.mutate({ file: null });
          }}
          disabled={logo.isPending}
          className="rounded-[11px] border border-border-strong px-3.5 py-[9px] text-[13.5px] font-semibold text-muted disabled:opacity-50"
        >
          {t('chainDetail.removeLogo')}
        </button>
      ) : null}
    </>
  );
  const logoErrorAlert = logo.isError ? (
    <p role="alert" className="mt-2.5 text-[12.5px] text-danger-ink">
      {t('chainDetail.logoError')}
    </p>
  ) : null;

  const venueColumns: DataTableColumn<ChainVenue>[] = [
    {
      key: 'name',
      label: t('venues.colVenue'),
      render: (row) => {
        const flagged = row.noShowFlagged;
        return (
          <div className={cn('flex min-w-0 items-center gap-[9px]', !flagged && 'pl-6')}>
            {flagged ? (
              <FlagIcon size={15} className="shrink-0 text-danger" label={t('chains.redFlag')} />
            ) : null}
            <span className="font-semibold text-ink">{row.name}</span>
          </div>
        );
      },
    },
    {
      key: 'address',
      label: t('venues.colAddress'),
      render: (row) => <span className="text-muted">{row.address}</span>,
    },
    {
      key: 'status',
      label: t('venues.colStatus'),
      render: (row) => <VenueStatusPill status={row.status} />,
    },
    {
      key: 'sold',
      label: t('chains.colSold'),
      align: 'right',
      cellClassName: 'tabular-nums',
      render: (row) => formatNumber(row.soldTotal30d, i18n.language),
    },
    {
      key: 'rate',
      label: t('chains.colRate'),
      align: 'right',
      render: (row) => (
        <RateCell
          rate={row.noShowRate30d}
          flagged={row.noShowFlagged}
          count={row.noShowCount30d}
          language={i18n.language}
        />
      ),
    },
    {
      key: 'createdAt',
      label: t('venues.colJoined'),
      cellClassName: 'tabular-nums',
      render: (row) => formatDate(row.createdAt, i18n.language),
    },
    {
      key: 'actions',
      label: t('venues.colActions'),
      align: 'right',
      render: (row) => <VenueLifecycleActions venue={row} />,
    },
  ];

  return (
    <>
      {back}

      {/* Non-blocking note from the Novi lanac dialog: the chain was created,
          only its logo upload failed — retry lives right here on this page. */}
      {logoUploadFailed ? (
        <div
          role="status"
          className="mb-3.5 rounded-[13px] bg-accent-soft px-[15px] py-[13px] text-[13px] leading-normal text-accent-ink"
        >
          {t('chainDetail.logoUploadFailedNote')}
        </div>
      ) : null}

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            {d.chain.logoUrl !== null ? (
              <img
                src={d.chain.logoUrl}
                alt={t('chainDetail.logoAlt', { name: d.chain.name })}
                className="h-11 w-11 rounded-[12px] border border-border object-cover"
              />
            ) : (
              <div className="flex h-11 w-11 items-center justify-center rounded-[12px] border border-border bg-bg text-muted">
                <VenuesIcon size={22} strokeWidth={1.8} label={t('chainDetail.noLogo')} />
              </div>
            )}
            <h1 className="font-display text-[28px] font-semibold tracking-[-0.01em] text-ink">
              {d.chain.name}
            </h1>
            <VenueStatusPill status={d.chain.status} />
            {redFlag.above25 ? (
              <Badge tone="danger" className="gap-1.5 py-1 font-bold tracking-normal">
                <FlagIcon size={13} />
                {t('chainDetail.redFlag')}
              </Badge>
            ) : null}
          </div>
          <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.1em] text-muted">
            {t('chainDetail.meta', {
              pib: d.chain.pib,
              reg: d.chain.registrationNumber,
              date: formatDate(d.chain.createdAt, i18n.language),
            })}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setEditOpen(true);
            }}
            className="rounded-xl border border-border-strong px-[17px] py-[11px] text-[14.5px] font-bold text-muted"
          >
            {t('chainDetail.editData')}
          </button>
          <button
            type="button"
            onClick={() => {
              setPricingOpen(true);
            }}
            className="inline-flex items-center gap-[9px] rounded-xl bg-primary-strong px-[17px] py-[11px] text-[14.5px] font-bold text-on-primary"
          >
            {t('chainDetail.editPricing')}
          </button>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-5">
        <KpiCard
          label={t('chainDetail.kpiVenues')}
          value={formatNumber(venueTotal, i18n.language)}
          sub={breakdown}
        />
        <KpiCard
          label={t('chainDetail.kpiSold')}
          value={formatNumber(kpi.soldTotal30d, i18n.language)}
          sub={t('chainDetail.kpiSoldSub')}
        />
        <KpiCard
          label={t('chainDetail.kpiRate')}
          value={formatPercentFixed(kpi.noShowRate30d, i18n.language)}
          sub={t('chainDetail.kpiRateSub', { count: kpi.noShowCount30d })}
          danger={rateDanger}
        />
        <KpiCard
          label={t('chainDetail.kpiProven')}
          value={`${formatNumber(kpi.disputesProvenFalse, i18n.language)} / ${formatNumber(kpi.terminationThreshold, i18n.language)}`}
          valueClassName={kpi.disputesProvenFalse > 0 ? 'text-danger-ink' : undefined}
          sub={t('chainDetail.openDisputes', { count: kpi.disputesOpen })}
        />
        <KpiCard
          label={t('chainDetail.kpiInvoice', { period: periodLabel(period, i18n.language) })}
          value={
            kpi.currentPeriodInvoiceTotal === null ? (
              EM_DASH
            ) : (
              <>
                {formatNumber(kpi.currentPeriodInvoiceTotal, i18n.language)}{' '}
                <span className="text-sm font-semibold text-muted">{CURRENCY_UNIT}</span>
              </>
            )
          }
          valueClassName="text-[22px]"
          sub={
            <Link
              to={`/admin/invoices?chainId=${d.chain.id}&period=${period}`}
              className="text-primary-text"
            >
              {t('chainDetail.openStatement')}
            </Link>
          }
        />
      </div>

      {/* Danger banner — the termination sentence only at 1/2. */}
      {redFlag.above25 && redFlag.worstVenue ? (
        <div className="flex items-start gap-[13px] rounded-2xl border border-danger bg-danger-soft px-[18px] py-3.5">
          <WarnTriangleIcon size={19} className="mt-px shrink-0 text-danger-ink" />
          <p className="text-[13.5px] leading-normal text-danger-ink">
            <Trans
              t={t}
              i18nKey="chainDetail.banner"
              values={{
                name: redFlag.worstVenue.name,
                rate: formatPercentFixed(redFlag.worstVenue.noShowRate, i18n.language),
              }}
              components={{ b: <b /> }}
            />
            {kpi.disputesProvenFalse === kpi.terminationThreshold - 1
              ? ` ${t('chainDetail.bannerSecond')}`
              : null}
          </p>
        </div>
      ) : null}

      {/* Lokali u lancu or the empty state. */}
      {d.venues.length === 0 ? (
        <div className="flex flex-col items-center rounded-[20px] border border-border-strong bg-surface px-10 py-[52px] text-center">
          <div className="flex h-[52px] w-[52px] items-center justify-center rounded-2xl border border-border bg-bg text-muted">
            <VenuesIcon size={24} strokeWidth={1.8} />
          </div>
          <h2 className="mt-[18px] font-display text-xl font-semibold text-ink">
            {t('chainDetail.emptyTitle')}
          </h2>
          <p className="mt-2 max-w-[380px] text-[14.5px] leading-normal text-muted">
            {`${t('chainDetail.emptyCreated', {
              name: d.chain.name,
              date: formatDate(d.chain.createdAt, i18n.language),
            })} ${
              owner && owner.passwordSetAt === null
                ? t('chainDetail.emptyInvited')
                : t('chainDetail.emptyActive')
            }`}
          </p>
          {owner && owner.passwordSetAt === null ? (
            <div className="mt-[18px]">{resendInviteButton}</div>
          ) : null}
        </div>
      ) : (
        <section className="overflow-hidden rounded-[20px] border border-border bg-surface">
          <div className="flex items-center justify-between gap-4 px-[22px] pb-3.5 pt-[18px]">
            <span className="font-display text-[17px] font-semibold text-ink">
              {t('chainDetail.venuesTitle')}
            </span>
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
              {t('chainDetail.venuesMeta', { count: d.venues.length })}
            </span>
          </div>
          <DataTable<ChainVenue>
            columns={venueColumns}
            rows={d.venues}
            rowKey={(row) => row.id}
            emptyText={t('chainDetail.emptyTitle')}
            cellPadding="px-[22px] py-[13px]"
            headerCellPadding="px-[22px] py-[11px]"
            headerRowClassName="border-y border-border text-[10px]"
            rowClassName={(row) => (row.status === 'SUSPENDED' ? 'bg-surface-2' : undefined)}
            trailingRow={
              <tr className="border-t border-border-strong bg-bg">
                <td
                  colSpan={3}
                  className="px-[22px] py-3.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted"
                >
                  {t('chainDetail.totals')}
                </td>
                <td className="px-[22px] py-3.5 text-right font-bold tabular-nums text-ink">
                  {formatNumber(kpi.soldTotal30d, i18n.language)}
                </td>
                <td
                  className={cn(
                    'px-[22px] py-3.5 text-right font-bold tabular-nums',
                    rateDanger ? 'text-danger-ink' : 'text-ink',
                  )}
                >
                  {formatPercentFixed(kpi.noShowRate30d, i18n.language)}
                </td>
                <td colSpan={2} />
              </tr>
            }
          />
        </section>
      )}

      {/* Cenovnik + Vlasnik cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-[18px] border border-border bg-surface px-5 py-[18px]">
          <div className="mb-3.5 flex items-center justify-between gap-3">
            <p className="font-mono text-[10.5px] uppercase tracking-[0.09em] text-muted">
              {t('chainDetail.pricingTitle')}
            </p>
            <button
              type="button"
              onClick={() => {
                setPricingOpen(true);
              }}
              className="text-[13px] font-semibold text-primary-text"
            >
              {t('chainDetail.edit')}
            </button>
          </div>
          <div className="flex gap-6">
            <div>
              <p className="text-[12.5px] text-muted">{t('pricing.bagFeeLabel')}</p>
              <BagFeeHeadline fields={pricing.current} language={i18n.language} />
              {pricing.current.feeModel === 'PERCENT' ? (
                <p className="mt-1 max-w-[260px] text-[12px] leading-normal text-muted">
                  {t('pricing.percentNote')}
                </p>
              ) : null}
            </div>
            <div>
              <p className="text-[12.5px] text-muted">{t('pricing.monthlyFeeLabel')}</p>
              <p className="mt-[3px] font-display text-xl font-bold tabular-nums text-ink">
                {formatNumber(pricing.current.monthlyFeePerVenue, i18n.language)}{' '}
                <span className="text-[13px] font-semibold text-muted">{CURRENCY_UNIT}</span>
              </p>
            </div>
          </div>
          <p className="mt-3 text-[12.5px] text-muted">
            {t('chainDetail.pricingValidFrom', {
              date: formatDate(periodStart(pricing.current.validFromPeriod), i18n.language),
            })}
          </p>
          {pricing.pending ? (
            <p className="mt-1.5 text-[12.5px] font-semibold text-accent-ink">
              {t('chainDetail.pricingPendingLine', {
                date: formatDate(periodStart(pricing.pending.validFromPeriod), i18n.language),
                bagFee: formatBagFee(pricing.pending, i18n.language),
                monthlyFee: formatPrice(pricing.pending.monthlyFeePerVenue, i18n.language),
              })}
            </p>
          ) : null}
          {/* The trial read-only line under the pricing values. */}
          <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-border pt-3">
            <div>
              <p className="font-mono text-[10.5px] uppercase tracking-[0.09em] text-muted">
                {t('chainDetail.trialTitle')}
              </p>
              <p className="mt-1 text-[13px] font-semibold text-ink">{trialLine}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setTrialOpen(true);
              }}
              className="text-[13px] font-semibold text-primary-text"
            >
              {t('chainDetail.trialEdit')}
            </button>
          </div>
        </div>

        <div className="rounded-[18px] border border-border bg-surface px-5 py-[18px]">
          {owner ? (
            <>
              <p className="mb-3.5 font-mono text-[10.5px] uppercase tracking-[0.09em] text-muted">
                {t('chainDetail.ownerTitle')}
              </p>
              <p className="text-[15px] font-semibold text-ink">{owner.name}</p>
              <p className="mt-[3px] text-[13.5px] text-muted">
                {owner.passwordSetAt
                  ? t('chainDetail.ownerActive', {
                      email: owner.email,
                      date: formatDate(owner.passwordSetAt, i18n.language),
                    })
                  : t('chainDetail.ownerInvited', { email: owner.email })}
              </p>
              <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
                {owner.passwordSetAt ? (
                  <button
                    type="button"
                    onClick={() => {
                      sendMail('send-password-reset');
                    }}
                    disabled={ownerMail.isPending}
                    className="rounded-[11px] border border-border-strong px-3.5 py-[9px] text-[13.5px] font-semibold text-muted disabled:opacity-50"
                  >
                    {t('chainDetail.sendReset')}
                  </button>
                ) : (
                  resendInviteButton
                )}
                {logoActions}
                <button
                  type="button"
                  onClick={() => {
                    setTerminateReason('');
                    terminate.reset();
                    setTerminateOpen(true);
                  }}
                  className="rounded-[11px] border border-border-strong px-3.5 py-[9px] text-[13.5px] font-semibold text-danger-ink"
                >
                  {t('chainDetail.terminateChain')}
                </button>
              </div>
              {logoErrorAlert}
              {mailSent ? (
                <p className="mt-2.5 font-mono text-[11px] uppercase tracking-[0.08em] text-success-ink">
                  {t('chainDetail.mailSent')}
                </p>
              ) : null}
              {ownerMail.isError ? (
                <p role="alert" className="mt-2.5 text-[12.5px] text-danger-ink">
                  {mailErrorText}
                </p>
              ) : null}
            </>
          ) : (
            /* Legacy ownerless chain — no owner card; the logo actions and the
               raskid stay reachable. */
            <div className="flex h-full flex-col justify-center">
              <div className="flex flex-wrap items-center gap-2.5">
                {logoActions}
                <button
                  type="button"
                  onClick={() => {
                    setTerminateReason('');
                    terminate.reset();
                    setTerminateOpen(true);
                  }}
                  className="rounded-[11px] border border-border-strong px-3.5 py-[9px] text-[13.5px] font-semibold text-danger-ink"
                >
                  {t('chainDetail.terminateChain')}
                </button>
              </div>
              {logoErrorAlert}
            </div>
          )}
        </div>
      </div>

      {pricingOpen ? (
        <PricingDialog
          open
          onOpenChange={setPricingOpen}
          chainId={d.chain.id}
          chainName={d.chain.name}
          venueCount={venueTotal}
          pricing={pricing}
          currentPeriod={kpi.currentPeriod}
        />
      ) : null}

      {trialOpen ? (
        <TrialDialog
          open
          onOpenChange={setTrialOpen}
          chainId={d.chain.id}
          chainName={d.chain.name}
          trial={d.trial}
        />
      ) : null}

      {editOpen ? (
        <EditChainDialog
          open
          onOpenChange={setEditOpen}
          chain={{
            id: d.chain.id,
            name: d.chain.name,
            pib: d.chain.pib,
            registrationNumber: d.chain.registrationNumber,
            contactEmail: d.chain.contactEmail,
            contactPhone: d.chain.contactPhone,
            billingEmail: d.chain.billingEmail,
          }}
        />
      ) : null}

      {/* Modal · Raskini ceo lanac — the venue danger modal language, chain-wide. */}
      <Dialog
        open={terminateOpen}
        onOpenChange={(next) => {
          if (!next) setTerminateOpen(false);
        }}
        title={t('chainDetail.terminateTitle')}
        titleClassName="text-[21px] font-semibold text-danger-ink"
        icon={<WarnTriangleIcon className="shrink-0 text-danger-ink" />}
        overlayClassName="bg-ink/45"
        contentClassName="admin-scope max-w-[508px] rounded-[20px] border-danger px-[26px] py-6 shadow-none"
      >
        <p className="mb-4 mt-2.5 text-sm leading-[1.55] text-muted">
          {`${d.chain.name} · ${t('venues.venuesCount', { count: venueTotal })}`}
        </p>
        <div className="flex flex-col gap-[9px] rounded-[14px] border border-danger bg-danger-soft px-4 py-3.5 text-[13.5px] text-danger-ink">
          {(['terminateRow1', 'terminateRow2', 'terminateRow3', 'terminateRow4'] as const).map(
            (key) => (
              <div key={key} className="flex gap-[9px]">
                <span>•</span>
                <span>
                  <Trans t={t} i18nKey={`chainDetail.${key}`} components={{ b: <b /> }} />
                </span>
              </div>
            ),
          )}
        </div>
        <div className="mt-4 flex flex-col gap-2">
          <label htmlFor="chain-terminate-reason" className="text-[13px] font-semibold text-muted">
            {t('chainDetail.terminateReasonLabel')}{' '}
            <span className="text-danger-ink">{t('chainDetail.reasonRequired')}</span>
          </label>
          <textarea
            id="chain-terminate-reason"
            rows={3}
            value={terminateReason}
            onChange={(event) => {
              setTerminateReason(event.target.value);
            }}
            placeholder={t('chainDetail.terminateReasonPlaceholder')}
            className="resize-none rounded-xl border border-border-strong bg-surface px-[13px] py-[11px] font-sans text-sm text-ink"
          />
        </div>
        {terminate.isError ? (
          <p role="alert" className="mt-3 text-sm text-danger-ink">
            {t('chainDetail.terminateError')}
          </p>
        ) : null}
        <div className="mt-5 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={() => {
              setTerminateOpen(false);
            }}
            className="rounded-xl border border-border-strong px-4 py-[11px] text-sm font-semibold text-muted"
          >
            {t('chainDetail.cancel')}
          </button>
          <button
            type="button"
            disabled={terminateReason.trim().length < REASON_MIN || terminate.isPending}
            onClick={() => {
              terminate.mutate(
                { reason: terminateReason.trim() },
                {
                  onSuccess: () => {
                    setTerminateOpen(false);
                  },
                },
              );
            }}
            className="rounded-xl bg-danger px-[18px] py-[11px] text-sm font-bold text-white disabled:opacity-50"
          >
            {t('chainDetail.terminateConfirm')}
          </button>
        </div>
      </Dialog>
    </>
  );
}
