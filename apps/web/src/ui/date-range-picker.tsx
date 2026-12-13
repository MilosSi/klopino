import { CalendarBlank, X } from '@phosphor-icons/react';
import * as Popover from '@radix-ui/react-popover';
import { useState } from 'react';
import { DayPicker, type DateRange as DayPickerRange } from 'react-day-picker';
import { srLatn } from 'react-day-picker/locale';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/cn';
import { localeTag } from '../lib/format';
import { DAY_PICKER_LOCALES, toDate, toISO, useTwoMonths } from './calendar-shared';

/**
 * Clearable date-range picker: the app's token-styled `react-day-picker` in a
 * popover (same anatomy as `venue/overview/period-control.tsx`, minus presets
 * and the 366-day cap). i18n-agnostic — the caller passes every visible string
 * (`ariaLabel`, `placeholder`, `clearLabel`); i18n is used only to pick the
 * calendar locale + date format via `i18n.language`.
 *
 * `from`/`to` are `'YYYY-MM-DD'` or `''` (open-ended side). A completed 2-click
 * range emits `onChange({ from, to })` and closes; the clear control resets both.
 */
export function DateRangePicker({
  from,
  to,
  onChange,
  min,
  max,
  ariaLabel,
  placeholder,
  clearLabel,
  className,
}: {
  from: string;
  to: string;
  onChange: (next: { from: string; to: string }) => void;
  min?: string;
  max?: string;
  ariaLabel?: string;
  placeholder: string;
  clearLabel: string;
  className?: string;
}) {
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const twoMonths = useTwoMonths();
  // In-progress selection while the popover is open (from picked, to pending).
  const [draft, setDraft] = useState<DayPickerRange | undefined>(undefined);

  const fmt = new Intl.DateTimeFormat(localeTag(i18n.language), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const hasRange = from !== '' || to !== '';
  const label =
    from && to
      ? `${fmt.format(toDate(from))} – ${fmt.format(toDate(to))}`
      : from
        ? fmt.format(toDate(from))
        : to
          ? fmt.format(toDate(to))
          : placeholder;

  const selected: DayPickerRange | undefined =
    draft ??
    (from || to
      ? { from: from ? toDate(from) : undefined, to: to ? toDate(to) : undefined }
      : undefined);

  const handleSelect = (_next: DayPickerRange | undefined, day: Date) => {
    // Range mode quirk: once a full range exists, the next click "extends" it.
    // We want the second click to COMPLETE the range and a fresh open to start over.
    if (draft?.from && !draft.to) {
      const start = draft.from <= day ? draft.from : day;
      const end = draft.from <= day ? day : draft.from;
      onChange({ from: toISO(start), to: toISO(end) });
      setDraft(undefined);
      setOpen(false);
      return;
    }
    setDraft({ from: day, to: undefined });
  };

  return (
    <div className={cn('flex items-center gap-1', className)}>
      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) setDraft(undefined);
        }}
      >
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label={ariaLabel}
            className={cn(
              'flex items-center gap-2 rounded-md border border-border-strong bg-surface px-2.5 py-2 text-sm font-medium text-ink tabular-nums transition-colors hover:bg-surface-2',
            )}
          >
            <CalendarBlank size={15} aria-hidden="true" className="shrink-0 text-muted" />
            {hasRange ? label : <span className="text-muted">{placeholder}</span>}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={6}
            collisionPadding={12}
            className="klopino-calendar z-50 max-w-[calc(100vw-1.5rem)] overflow-x-auto rounded-xl border border-border bg-surface p-3 shadow-md"
          >
            <DayPicker
              mode="range"
              numberOfMonths={twoMonths ? 2 : 1}
              locale={
                DAY_PICKER_LOCALES[i18n.language as keyof typeof DAY_PICKER_LOCALES] ?? srLatn
              }
              selected={selected}
              onSelect={handleSelect}
              defaultMonth={from ? toDate(from) : to ? toDate(to) : undefined}
              disabled={[
                ...(min ? [{ before: toDate(min) }] : []),
                ...(max ? [{ after: toDate(max) }] : []),
              ]}
              showOutsideDays
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {hasRange && (
        <button
          type="button"
          aria-label={clearLabel}
          title={clearLabel}
          onClick={() => onChange({ from: '', to: '' })}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface text-muted transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <X size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
