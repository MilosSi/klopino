import { Pause, Plus, PushPin, Sliders, UserPlus } from '@phosphor-icons/react';
import type { StaffRole, VenueResponse } from '@so/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { OVERVIEW_KEY } from '../../../lib/overview';
import { useAdjustOffer, useDailyOffers } from '../../../lib/venue-day';
import { Dialog } from '../../../ui/dialog';
import { Input } from '../../../ui/input';
import { SelectMenu } from '../../../ui/select-menu';
import { AddStaffDialog } from '../add-staff-dialog';
import { AddVenueDialog } from '../add-venue-dialog';
import { DialogFooter, ErrorNote } from '../dialog-parts';
import { NotesManagerDialog } from '../notes/notes-manager-dialog';

function VenueSelect({
  venues,
  value,
  onChange,
}: {
  venues: VenueResponse[];
  value: string;
  onChange: (venueId: string) => void;
}) {
  const { t } = useTranslation('venue');
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">
        {t('dialog.venueLabel')}
      </label>
      <SelectMenu
        id={id}
        value={value}
        onValueChange={onChange}
        className="w-full"
        options={venues.map((venue) => ({ value: venue.id, label: venue.name }))}
      />
    </div>
  );
}

/**
 * Pause / adjust today's offers for one venue (PATCH absolute total). A
 * day can hold up to one offer per category — adjust edits each row under its
 * category name; pause zeroes every still-open row (one button, whole day).
 */
function OfferDialog({
  mode,
  venues,
  initialVenueId,
  onClose,
}: {
  mode: 'pause' | 'adjust';
  venues: VenueResponse[];
  initialVenueId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation('venue');
  const client = useQueryClient();
  const [venueId, setVenueId] = useState(initialVenueId);
  const [drafts, setDrafts] = useState<Record<string, number>>({});
  const offersQuery = useDailyOffers(venueId);
  const adjust = useAdjustOffer(venueId);
  const amountId = useId();

  const offers = offersQuery.data ?? [];
  const totalFor = (offerId: string, fallback: number) => drafts[offerId] ?? fallback;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (offers.length === 0) return;
    void (async () => {
      // Sequential per-offer PATCHes; a failure stops the batch and surfaces
      // through adjust.error (the dialog stays open for a retry).
      try {
        for (const offer of offers) {
          const bagCountTotal = mode === 'pause' ? 0 : totalFor(offer.id, offer.bagCountTotal);
          // Idempotence at the UI level: skip rows that would not change.
          if (mode === 'pause' && offer.status === 'CLOSED') continue;
          if (mode === 'adjust' && bagCountTotal === offer.bagCountTotal) continue;
          const ok = await adjust.mutateAsync({ offerId: offer.id, bagCountTotal }).then(
            () => true,
            () => false,
          );
          if (!ok) return;
        }
        onClose();
      } finally {
        // Earlier offers in the batch may already have been applied — the
        // Pregled list must refresh even when a later PATCH failed.
        await client.invalidateQueries({ queryKey: OVERVIEW_KEY });
      }
    })();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={mode === 'pause' ? t('dialog.pauseTitle') : t('dialog.adjustTitle')}
    >
      <form onSubmit={submit} className="mt-4 space-y-4">
        {venues.length > 1 ? (
          <VenueSelect
            venues={venues}
            value={venueId}
            onChange={(next) => {
              setVenueId(next);
              setDrafts({});
            }}
          />
        ) : null}

        {mode === 'pause' ? (
          <p className="text-sm text-muted">{t('dialog.pauseBody')}</p>
        ) : (
          <div className="space-y-3">
            {offers.map((offer) => (
              <div key={offer.id}>
                <label
                  htmlFor={`${amountId}-${offer.id}`}
                  className="mb-1.5 block text-sm font-medium text-ink"
                >
                  {offers.length > 1 ? t(`bagCategory.${offer.category}`) : t('dialog.adjustLabel')}
                </label>
                <Input
                  id={`${amountId}-${offer.id}`}
                  inputMode="numeric"
                  value={String(totalFor(offer.id, offer.bagCountTotal))}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '');
                    setDrafts((prev) => ({
                      ...prev,
                      [offer.id]: digits === '' ? 0 : Math.min(999, Number(digits)),
                    }));
                  }}
                />
              </div>
            ))}
          </div>
        )}

        {offersQuery.isSuccess && offers.length === 0 ? (
          <p className="text-sm text-muted">{t('overview.noOfferForVenue')}</p>
        ) : null}

        <ErrorNote error={adjust.error} />
        <DialogFooter
          onCancel={onClose}
          submitLabel={mode === 'pause' ? t('dialog.pauseConfirm') : t('dialog.adjustSave')}
          pending={adjust.isPending}
          disabled={offers.length === 0}
        />
      </form>
    </Dialog>
  );
}

type OpenAction = 'pause' | 'adjust' | 'addVenue' | 'addStaff' | 'note' | null;

/** The Pregled quick-action row. */
export function QuickActions({
  venues,
  actorRole,
  selectedVenueId,
}: {
  venues: VenueResponse[];
  actorRole: StaffRole;
  selectedVenueId: string | null;
}) {
  const { t } = useTranslation('venue');
  const [open, setOpen] = useState<OpenAction>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const initialVenueId = selectedVenueId ?? venues[0]?.id ?? '';

  const openAction = (action: OpenAction) => {
    setFlash(null);
    setOpen(action);
  };

  const actionClass =
    'flex items-center gap-2 rounded-[11px] border border-border-strong bg-bg px-[15px] py-2.5 text-sm font-semibold text-ink transition-colors hover:border-primary-strong hover:bg-surface hover:text-primary-text';

  return (
    <div>
      <div className="zc flex flex-wrap items-center gap-3.5 rounded-2xl border border-border bg-surface px-4 py-3">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-9 w-[3px] rounded-[2px] bg-primary-strong" />
          <span>
            <span className="block font-display text-base font-semibold text-ink">
              {t('overview.quickTitle')}
            </span>
            <span className="block font-mono text-[10px] uppercase tracking-[0.07em] text-muted">
              {t('overview.quickSub')}
            </span>
          </span>
        </div>
        <span aria-hidden="true" className="hidden h-9 w-px bg-border sm:block" />
        <div className="flex flex-1 flex-wrap gap-2">
          <button type="button" className={actionClass} onClick={() => openAction('pause')}>
            <Pause size={15} aria-hidden="true" />
            {t('overview.actions.pause')}
          </button>
          <button type="button" className={actionClass} onClick={() => openAction('adjust')}>
            <Sliders size={15} aria-hidden="true" />
            {t('overview.actions.adjust')}
          </button>
          {actorRole === 'CHAIN_OWNER' ? (
            <button type="button" className={actionClass} onClick={() => openAction('addVenue')}>
              <Plus size={15} aria-hidden="true" />
              {t('overview.actions.addVenue')}
            </button>
          ) : null}
          <button type="button" className={actionClass} onClick={() => openAction('addStaff')}>
            <UserPlus size={15} aria-hidden="true" />
            {t('overview.actions.addStaff')}
          </button>
          <button type="button" className={actionClass} onClick={() => openAction('note')}>
            <PushPin size={15} aria-hidden="true" />
            {t('overview.actions.note')}
          </button>
        </div>
      </div>

      {flash ? (
        <p
          role="status"
          className="mt-3 rounded-md bg-success-soft px-3 py-2 text-sm font-medium text-success-ink"
        >
          {flash}
        </p>
      ) : null}

      {open === 'pause' || open === 'adjust' ? (
        <OfferDialog
          mode={open}
          venues={venues}
          initialVenueId={initialVenueId}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open === 'addVenue' ? (
        <AddVenueDialog
          firstVenueId={venues[0]?.id ?? null}
          onClose={() => setOpen(null)}
          onDone={() => setFlash(t('dialog.venueCreated'))}
        />
      ) : null}
      {open === 'addStaff' ? (
        <AddStaffDialog
          actorRole={actorRole}
          venues={venues}
          onClose={() => setOpen(null)}
          onDone={() => setFlash(t('dialog.staffCreated'))}
        />
      ) : null}
      {open === 'note' ? (
        <NotesManagerDialog
          venues={venues.map((venue) => ({ id: venue.id, name: venue.name }))}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </div>
  );
}
