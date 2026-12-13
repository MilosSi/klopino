import type { VenueNoteResponse, VenueResponse } from '@so/contracts';
import { belgradeDateISO } from '@so/contracts';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useCreateNote, useUpdateNote } from '../../../lib/notes';
import { DatePicker } from '../../../ui/date-picker';
import { MultiCombobox } from '../../../ui/multi-combobox';
import { DialogFooter, ErrorNote } from '../dialog-parts';

/** Create/edit form for one napomena: body (≤500 + counter), venue
 *  multi-select, date ≥ today. Rendered inside a Dialog by its callers. */
export function NoteForm({
  note,
  venues,
  onDone,
  onCancel,
}: {
  note: VenueNoteResponse | null; // null = create
  venues: Pick<VenueResponse, 'id' | 'name'>[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('venue');
  const today = belgradeDateISO(new Date());
  // A day-bound shift note is never scheduled years out — cap the picker at the
  // end of next year so the calendar can't wander into absurd years.
  const maxDate = `${Number(today.slice(0, 4)) + 1}-12-31`;
  const [body, setBody] = useState(note?.body ?? '');
  const [noteDate, setNoteDate] = useState(note?.noteDate ?? today);
  const [venueIds, setVenueIds] = useState<string[]>(note?.venues.map((venue) => venue.id) ?? []);
  const create = useCreateNote();
  // Hooks rules require calling both; only one is ever fired (create when note is null).
  const update = useUpdateNote(note?.id ?? '');
  const mutation = note !== null ? update : create;
  const ids = { body: useId(), date: useId(), venues: useId() };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    mutation.mutate({ body, noteDate, venueIds }, { onSuccess: () => onDone() });
  };

  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.body} className="text-sm font-medium text-ink">
          {t('napomene.bodyLabel')}
        </label>
        <textarea
          id={ids.body}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          maxLength={500}
          rows={4}
          required
          className="w-full rounded-lg border border-border-strong bg-surface-2 px-3.5 py-2.5 text-ink transition-colors placeholder:text-muted focus:border-primary-strong"
          placeholder={t('napomene.bodyPlaceholder')}
        />
        <p className="text-right text-xs text-muted">{body.length}/500</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.date} className="text-sm font-medium text-ink">
          {t('napomene.dateLabel')}
        </label>
        <DatePicker
          id={ids.date}
          value={noteDate}
          min={today}
          max={maxDate}
          onChange={setNoteDate}
          ariaLabel={t('napomene.dateLabel')}
          placeholder={t('napomene.dateLabel')}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.venues} className="text-sm font-medium text-ink">
          {t('napomene.venuesLabel')}
        </label>
        <MultiCombobox
          id={ids.venues}
          values={venueIds}
          onValuesChange={setVenueIds}
          options={venues.map((venue) => ({ value: venue.id, label: venue.name }))}
          ariaLabel={t('napomene.venuesLabel')}
          placeholder={t('zaposleni.venuesPlaceholder')}
          searchPlaceholder={t('zaposleni.venueSearch')}
          emptyText={t('zaposleni.noResults')}
          selectAllLabel={t('zaposleni.venuesSelectAll')}
        />
      </div>
      <ErrorNote error={mutation.error} />
      <DialogFooter
        onCancel={onCancel}
        submitLabel={note !== null ? t('napomene.save') : t('napomene.addSubmit')}
        pending={mutation.isPending}
        disabled={venueIds.length === 0 || body.trim().length === 0}
      />
    </form>
  );
}
