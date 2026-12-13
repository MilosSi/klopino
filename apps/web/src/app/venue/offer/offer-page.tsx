import type {
  OfferTemplateCreateRequest,
  OfferTemplateResponse,
  PublishMode,
  StaffMeResponse,
  VenueResponse,
} from '@so/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOutletContext } from 'react-router';
import { cn } from '../../../lib/cn';
import { errorMessageKey } from '../../../lib/error-code';
import { formatPrice, localeTag } from '../../../lib/format';
import {
  useCreateChainDefault,
  useCreateOverride,
  useDeleteTemplate,
  useSetOfferSource,
  useUpdateTemplate,
  useVenueDetail,
  useVenueTemplates,
} from '../../../lib/offer-templates';
import { useUpdateVenueProfile } from '../../../lib/venue-profile';
import { Button } from '../../../ui/button';
import type { VenueShellContext } from '../venue-shell';
import { formatDaysShort, offerSource, splitTemplates } from './ponuda-logic';
import { TemplateDialog } from './template-dialog';

/**
 * One quiet line of template facts: days · window · one segment per category
 * line („Standard kesa · 3 kom · 400 RSD").
 */
function TemplateSummary({ template }: { template: OfferTemplateResponse }) {
  const { t, i18n } = useTranslation('venue');
  const locale = localeTag(i18n.language);
  return (
    <span className="text-[13px] text-muted">
      <span className="whitespace-nowrap">{formatDaysShort(template.daysOfWeek, locale)}</span>
      {' · '}
      <span className="whitespace-nowrap font-mono">
        {template.windowStartLocal} – {template.windowEndLocal}
      </span>
      {template.lines.map((line) => (
        <span key={line.category}>
          {' · '}
          <span className="whitespace-nowrap">
            {t('ponuda.lineSummary', {
              category: t(`bagCategory.${line.category}`),
              count: line.bagCount,
              price: formatPrice(line.price, i18n.language),
            })}
          </span>
        </span>
      ))}
    </span>
  );
}

function SourceBadge({ source }: { source: 'CHAIN' | 'OWN' }) {
  const { t } = useTranslation('venue');
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold',
        source === 'OWN' ? 'bg-accent-soft text-primary-text' : 'bg-surface-2 text-muted',
      )}
    >
      {source === 'OWN' ? t('ponuda.source.own') : t('ponuda.source.chain')}
    </span>
  );
}

function InactiveBadge({ active }: { active: boolean }) {
  const { t } = useTranslation('venue');
  if (active) return null;
  return (
    <span className="inline-flex items-center rounded-full bg-danger-soft px-2.5 py-0.5 text-xs font-bold text-danger-ink">
      {t('ponuda.inactive')}
    </span>
  );
}

/** A quiet outline pill flagging templates the venue publishes by hand (MANUAL). */
function ManualBadge({ publishMode }: { publishMode: PublishMode }) {
  const { t } = useTranslation('venue');
  if (publishMode !== 'MANUAL') return null;
  return (
    <span className="inline-flex items-center rounded-full border border-border-strong px-2.5 py-0.5 text-xs font-bold text-muted">
      {t('ponuda.manualBadge')}
    </span>
  );
}

/**
 * The chain-default hero: what every venue publishes unless it opts out. Only
 * the CHAIN_OWNER edits it; venue owners see it read-only (the API guard
 * stays the source of truth).
 */
function ChainDefaultCard({
  chainDefault,
  chainId,
  canEdit,
  loading,
}: {
  chainDefault: OfferTemplateResponse | null;
  chainId: string | null;
  canEdit: boolean;
  loading: boolean;
}) {
  const { t, i18n } = useTranslation('venue');
  const [dialog, setDialog] = useState<'create' | 'edit' | null>(null);
  const createChainDefault = useCreateChainDefault(chainId ?? '');
  const updateTemplate = useUpdateTemplate();

  const closeDialog = () => {
    setDialog(null);
    createChainDefault.reset();
    updateTemplate.reset();
  };
  const submit = (request: OfferTemplateCreateRequest) => {
    if (dialog === 'create') {
      createChainDefault.mutate(request, { onSuccess: closeDialog });
    } else if (chainDefault) {
      updateTemplate.mutate(
        { templateId: chainDefault.id, body: request },
        { onSuccess: closeDialog },
      );
    }
  };

  return (
    <section
      className="zc-hero rounded-[22px] border border-border-strong p-6 pb-5"
      style={{
        background:
          'linear-gradient(158deg, var(--color-surface) 0%, var(--color-accent-soft-bg) 160%)',
      }}
    >
      <p className="font-mono text-[11px] uppercase tracking-[0.09em] text-muted">
        {t('ponuda.chainCard.micro')}
      </p>

      {loading ? (
        <p className="mt-4 text-sm text-muted">{t('shell.loading')}</p>
      ) : chainDefault ? (
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            {/* The category ladder is the headline. */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="space-y-0.5">
                {chainDefault.lines.map((line) => (
                  <p key={line.category} className="flex items-baseline gap-2.5">
                    <span className="font-display text-[22px] font-bold leading-tight text-ink">
                      {t(`bagCategory.${line.category}`)}
                    </span>
                    <span className="text-sm text-muted">
                      {t('ponuda.lineFacts', {
                        count: line.bagCount,
                        price: formatPrice(line.price, i18n.language),
                      })}
                    </span>
                  </p>
                ))}
              </div>
              <InactiveBadge active={chainDefault.active} />
              <ManualBadge publishMode={chainDefault.publishMode} />
            </div>
            <p className="mt-1.5 text-sm text-muted">
              <span className="whitespace-nowrap">
                {formatDaysShort(chainDefault.daysOfWeek, localeTag(i18n.language))}
              </span>
              {' · '}
              <span className="whitespace-nowrap font-mono">
                {chainDefault.windowStartLocal} – {chainDefault.windowEndLocal}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-4">
            {canEdit ? (
              <Button variant="secondary" size="sm" onClick={() => setDialog('edit')}>
                {t('ponuda.chainCard.edit')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="mt-4">
          <p className="font-display text-lg font-semibold text-ink">
            {t('ponuda.chainCard.empty')}
          </p>
          <p className="mt-1 text-sm text-muted">{t('ponuda.chainCard.emptyHint')}</p>
          {canEdit && chainId ? (
            <Button
              variant="primary"
              size="sm"
              className="mt-3"
              onClick={() => setDialog('create')}
            >
              {t('ponuda.chainCard.create')}
            </Button>
          ) : null}
        </div>
      )}

      {!canEdit ? (
        <p className="mt-3 text-xs text-muted">{t('ponuda.chainCard.readOnly')}</p>
      ) : null}

      {dialog ? (
        <TemplateDialog
          title={t('ponuda.chainCard.dialogTitle')}
          initial={dialog === 'edit' ? chainDefault : null}
          pending={createChainDefault.isPending || updateTemplate.isPending}
          submitError={createChainDefault.error ?? updateTemplate.error}
          onSubmit={submit}
          onClose={closeDialog}
        />
      ) : null}
    </section>
  );
}

type RowDialog = 'create' | 'edit' | null;

/** The section reads only identity fields — the wire list is the public shape. */
type VenueRef = Pick<VenueResponse, 'id' | 'name'>;

/**
 * One venue's offer source: where it publishes from right now, the effective
 * facts, and the actions that change it. The create-own flow POSTs the
 * override FIRST and flips `usesChainDefault` after — every intermediate
 * state still publishes something (domain fallback).
 */
function VenueRow({ venue }: { venue: VenueRef }) {
  const { t } = useTranslation('venue');
  const detail = useVenueDetail(venue.id);
  const templates = useVenueTemplates(venue.id);
  const createOverride = useCreateOverride(venue.id);
  const updateTemplate = useUpdateTemplate();
  const deleteTemplate = useDeleteTemplate();
  const setSource = useSetOfferSource(venue.id);
  const updateProfile = useUpdateVenueProfile(venue.id);
  const [dialog, setDialog] = useState<RowDialog>(null);

  if (detail.isError || templates.isError) {
    return (
      <li className="flex items-center gap-3 px-5 py-4">
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">
          {venue.name}
        </span>
        <span role="alert" className="text-sm text-danger-ink">
          {t('errors.loadFailed')}
        </span>
      </li>
    );
  }
  if (!detail.data || !templates.data) {
    return (
      <li className="flex items-center gap-3 px-5 py-4">
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">
          {venue.name}
        </span>
        <span className="text-sm text-muted">{t('shell.loading')}</span>
      </li>
    );
  }

  const { chainDefault, override } = splitTemplates(templates.data);
  const source = offerSource(detail.data.usesChainDefault, override !== null);
  const effective = source === 'OWN' ? override : chainDefault;
  const paused = detail.data.publishingPaused;
  const busy =
    createOverride.isPending ||
    updateTemplate.isPending ||
    deleteTemplate.isPending ||
    setSource.isPending ||
    updateProfile.isPending;
  const mutationError =
    createOverride.error ??
    updateTemplate.error ??
    deleteTemplate.error ??
    setSource.error ??
    updateProfile.error;

  const closeDialog = () => {
    setDialog(null);
    createOverride.reset();
    updateTemplate.reset();
  };

  const submitDialog = async (request: OfferTemplateCreateRequest) => {
    if (dialog === 'create') {
      // Order matters: the override must exist BEFORE the venue opts out.
      await createOverride.mutateAsync(request);
      await setSource.mutateAsync({ usesChainDefault: false });
    } else if (override) {
      await updateTemplate.mutateAsync({ templateId: override.id, body: request });
    }
    closeDialog();
  };

  const removeOverride = async () => {
    if (!override) return;
    await deleteTemplate.mutateAsync({ templateId: override.id });
    // Deleting the own offer while it is the live source would leave the
    // defensive-fallback state — return the venue to the chain explicitly.
    if (!detail.data.usesChainDefault) {
      await setSource.mutateAsync({ usesChainDefault: true });
    }
  };

  return (
    <li className="px-5 py-4">
      {/* Phones stack name → facts → actions; from lg the row is one line.
          The name never competes with the buttons for width. */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between lg:gap-4">
        <div className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="break-words text-[15px] font-semibold text-ink">{venue.name}</span>
            <SourceBadge source={source === 'OWN' ? 'OWN' : 'CHAIN'} />
            {override ? <InactiveBadge active={override.active} /> : null}
            {effective ? <ManualBadge publishMode={effective.publishMode} /> : null}
            {paused ? (
              <span className="inline-flex items-center rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-bold text-warning-ink">
                {t('ponuda.pausedBadge')}
              </span>
            ) : null}
          </span>
          <p className="mt-1">
            {source === 'CHAIN_FALLBACK' ? (
              <span className="text-[13px] font-medium text-warning-ink">
                {t('ponuda.source.fallback')}
              </span>
            ) : effective ? (
              <TemplateSummary template={effective} />
            ) : (
              <span className="text-[13px] text-muted">{t('ponuda.noTemplate')}</span>
            )}
          </p>
        </div>
        <span className="flex flex-wrap items-center gap-2 lg:shrink-0">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => updateProfile.mutate({ publishingPaused: !paused })}
          >
            {paused ? t('ponuda.resume') : t('ponuda.pause')}
          </Button>
          {override ? (
            <>
              {source === 'OWN' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => void setSource.mutateAsync({ usesChainDefault: true })}
                >
                  {t('ponuda.actions.useChain')}
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => void setSource.mutateAsync({ usesChainDefault: false })}
                >
                  {t('ponuda.actions.useOwn')}
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => setDialog('edit')}
              >
                {t('ponuda.actions.edit')}
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => void removeOverride()}
              >
                {t('ponuda.actions.delete')}
              </Button>
            </>
          ) : (
            <>
              {source === 'CHAIN_FALLBACK' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => void setSource.mutateAsync({ usesChainDefault: true })}
                >
                  {t('ponuda.actions.useChain')}
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => setDialog('create')}
              >
                {t('ponuda.actions.createOwn')}
              </Button>
            </>
          )}
        </span>
      </div>

      {mutationError ? (
        <p role="alert" className="mt-1.5 text-sm text-danger-ink">
          {t(errorMessageKey(mutationError))}
        </p>
      ) : null}

      {dialog ? (
        <TemplateDialog
          title={
            dialog === 'create'
              ? t('ponuda.dialog.createOwnTitle', { venue: venue.name })
              : t('ponuda.dialog.editOwnTitle', { venue: venue.name })
          }
          initial={dialog === 'edit' ? override : chainDefault}
          pending={busy}
          submitError={createOverride.error ?? updateTemplate.error}
          onSubmit={(request) => void submitDialog(request)}
          onClose={closeDialog}
        />
      ) : null}
    </li>
  );
}

/** Reads the chain default through the first venue's template list. */
function useChainDefault(venueId: string | null) {
  const templates = useVenueTemplates(venueId ?? '');
  if (!venueId) return { chainDefault: null, loading: false };
  return {
    chainDefault: templates.data ? splitTemplates(templates.data).chainDefault : null,
    loading: templates.isPending,
  };
}

/** "Ponuda": the chain default + each venue's offer source, OWNER+. */
export function OfferSection({ venues, me }: { venues: VenueRef[]; me: StaffMeResponse }) {
  const { t } = useTranslation('venue');
  const firstVenueId = venues[0]?.id ?? null;
  const { chainDefault, loading } = useChainDefault(firstVenueId);

  return (
    <div className="space-y-[18px]">
      <header>
        <h1 className="font-display text-[32px] font-semibold tracking-[-0.02em] text-ink">
          {t('ponuda.title')}
        </h1>
        <p className="mt-1 text-[15px] text-muted">
          {me.chainName ? <span className="font-semibold text-ink">{me.chainName}</span> : null}
          {me.chainName ? ' · ' : ''}
          {t('ponuda.subtitle')}
        </p>
      </header>

      <ChainDefaultCard
        chainDefault={chainDefault}
        chainId={me.chainId}
        canEdit={me.role === 'CHAIN_OWNER'}
        loading={loading}
      />

      <section className="zc overflow-hidden rounded-[20px] border border-border bg-surface">
        <h2 className="border-b border-border px-5 pb-3.5 pt-4 font-display text-lg font-semibold text-ink">
          {t('ponuda.venuesTitle')}
        </h2>
        {venues.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">{t('ponuda.noVenues')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {venues.map((row) => (
              <VenueRow key={row.id} venue={row} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Route wrapper: pulls venues + identity from the shell outlet context. */
export function OfferRoute() {
  const context = useOutletContext<VenueShellContext>();
  if (context.me === undefined) return null;
  return <OfferSection venues={context.venues} me={context.me} />;
}
