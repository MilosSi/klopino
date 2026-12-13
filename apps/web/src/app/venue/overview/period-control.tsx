import { CalendarBlank } from '@phosphor-icons/react';
import * as Popover from '@radix-ui/react-popover';
import { useState } from 'react';
import { DayPicker, type DateRange as DayPickerRange } from 'react-day-picker';
import { srLatn } from 'react-day-picker/locale';
import { useTranslation } from 'react-i18next';
import { cn } from '../../../lib/cn';
import { localeTag } from '../../../lib/format';
import { DAY_PICKER_LOCALES, toDate, toISO, useTwoMonths } from '../../../ui/calendar-shared';
import {
  PERIOD_PRESETS,
  presetRange,
  rangeDays,
  todayISO,
  type DateRange,
} from '../../../lib/overview';

/**
 * Period filter (v2): presets that FILL a single from–to range + a custom
 * range calendar (react-day-picker in a popover, styled to tokens). The
 * comparison window is never chosen — the API derives it.
 */
export function PeriodControl({
  range,
  onChange,
}: {
  range: DateRange;
  onChange: (range: DateRange) => void;
}) {
  const { t, i18n } = useTranslation('venue');
  const [open, setOpen] = useState(false);
  const twoMonths = useTwoMonths();
  // In-progress selection while the popover is open (from picked, to pending).
  const [draft, setDraft] = useState<DayPickerRange | undefined>(undefined);

  const activePreset = PERIOD_PRESETS.find((preset) => {
    const candidate = presetRange(preset);
    return candidate.from === range.from && candidate.to === range.to;
  });

  const fmt = new Intl.DateTimeFormat(localeTag(i18n.language), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const rangeLabel =
    range.from === range.to
      ? fmt.format(toDate(range.from))
      : `${fmt.format(toDate(range.from))} – ${fmt.format(toDate(range.to))}`;

  const selected: DayPickerRange = draft ?? {
    from: toDate(range.from),
    to: toDate(range.to),
  };

  const handleSelect = (next: DayPickerRange | undefined, day: Date) => {
    // Range mode quirk: once a full range exists, the next click "extends" it.
    // We want the third click to START a fresh range instead.
    if (draft?.from && !draft.to) {
      const from = draft.from <= day ? draft.from : day;
      const to = draft.from <= day ? day : draft.from;
      if (rangeDays(toISO(from), toISO(to)) <= 366) {
        onChange({ from: toISO(from), to: toISO(to) });
        setDraft(undefined);
        setOpen(false);
      }
      return;
    }
    setDraft({ from: day, to: undefined });
    void next;
  };

  return (
    <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-end">
      <div className="flex gap-1 rounded-md border border-border bg-surface-2 p-1">
        {PERIOD_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            aria-pressed={activePreset === preset}
            onClick={() => onChange(presetRange(preset))}
            className={cn(
              'h-8 flex-1 rounded-[6px] px-2.5 text-xs font-semibold transition-colors sm:flex-none',
              activePreset === preset
                ? 'bg-surface text-ink shadow-sm'
                : 'text-muted hover:text-ink',
            )}
          >
            {t(`overview.period.${preset}`)}
          </button>
        ))}
      </div>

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
            aria-label={t('overview.periodFilterLabel')}
            className={cn(
              'flex items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-2.5 py-2 text-xs font-medium text-ink tabular-nums transition-colors hover:bg-surface-2 sm:justify-start sm:py-0',
              activePreset === undefined && 'border-primary-strong',
            )}
          >
            <CalendarBlank size={15} aria-hidden="true" className="text-muted" />
            {rangeLabel}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="end"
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
              defaultMonth={toDate(range.from)}
              disabled={{ after: toDate(todayISO()) }}
              showOutsideDays
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
