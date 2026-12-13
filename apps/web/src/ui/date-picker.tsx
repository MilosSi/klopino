import { CalendarBlank } from '@phosphor-icons/react';
import * as Popover from '@radix-ui/react-popover';
import { useState } from 'react';
import { DayPicker } from 'react-day-picker';
import { srLatn } from 'react-day-picker/locale';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/cn';
import { localeTag } from '../lib/format';
import { DAY_PICKER_LOCALES, toDate, toISO } from './calendar-shared';

/**
 * Single-date picker: the app's token-styled `react-day-picker` in a popover
 * (same anatomy as `venue/overview/period-control.tsx`). i18n-agnostic — the
 * caller passes every visible string (`ariaLabel`, `placeholder`); the only use
 * of i18n here is `i18n.language` to pick the calendar locale + date format.
 */
export function DatePicker({
  value,
  onChange,
  min,
  max,
  ariaLabel,
  placeholder,
  id,
  className,
}: {
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  ariaLabel?: string;
  placeholder: string;
  id?: string;
  className?: string;
}) {
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);

  const fmt = new Intl.DateTimeFormat(localeTag(i18n.language), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          id={id}
          aria-label={ariaLabel}
          className={cn(
            'flex items-center gap-2 rounded-md border border-border-strong bg-surface px-2.5 py-2 text-sm font-medium text-ink tabular-nums transition-colors hover:bg-surface-2',
            className,
          )}
        >
          <CalendarBlank size={15} aria-hidden="true" className="shrink-0 text-muted" />
          {value ? fmt.format(toDate(value)) : <span className="text-muted">{placeholder}</span>}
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
            mode="single"
            numberOfMonths={1}
            locale={DAY_PICKER_LOCALES[i18n.language as keyof typeof DAY_PICKER_LOCALES] ?? srLatn}
            selected={value ? toDate(value) : undefined}
            onSelect={(day) => {
              if (day) {
                onChange(toISO(day));
                setOpen(false);
              }
            }}
            defaultMonth={value ? toDate(value) : min ? toDate(min) : undefined}
            disabled={[
              ...(min ? [{ before: toDate(min) }] : []),
              ...(max ? [{ after: toDate(max) }] : []),
            ]}
            showOutsideDays
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
