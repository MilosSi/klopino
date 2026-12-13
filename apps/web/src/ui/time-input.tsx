import { parseTime, type Time } from '@internationalized/date';
import { DateInput, DateSegment, Label, TimeField } from 'react-aria-components';
import { cn } from '../lib/cn';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function toTime(value: string): Time | null {
  return TIME_RE.test(value) ? parseTime(value) : null;
}

function toHHMM(value: Time | null): string {
  if (!value) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(value.hour)}:${pad(value.minute)}`;
}

// With granularity="hour" React Aria hides the minute segment but still
// reports whatever minute the underlying Time carries (typically 0, but not
// guaranteed across paste/programmatic-set paths) — normalize to HH:00 so an
// hour-mode field can never emit a non-hour value.
function toHH00(value: Time | null): string {
  if (!value) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(value.hour)}:00`;
}

/**
 * 24h time field (v3) on React Aria's segmented TimeField: hour and minute are
 * separate, individually clamped segments (an impossible time like 79:88 cannot
 * be typed), editable by digits or arrow keys, screen-reader complete. Chosen
 * over the native `input type="time"` (OS-locale AM/PM) and over free-text
 * masks (no range guarantee). `hourCycle={24}` pins the display regardless of
 * the browser locale.
 */
export function TimeInput({
  label,
  value,
  onValueChange,
  granularity = 'minute',
  className,
}: {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  /** 'hour' hides the minute segment; the emitted value is normalized to HH:00. */
  granularity?: 'hour' | 'minute';
  className?: string;
}) {
  return (
    <TimeField
      value={toTime(value)}
      onChange={(next) => onValueChange(granularity === 'hour' ? toHH00(next) : toHHMM(next))}
      hourCycle={24}
      granularity={granularity}
      shouldForceLeadingZeros
      className={cn('flex flex-col gap-1.5', className)}
    >
      <Label className="text-sm font-medium text-ink">{label}</Label>
      <DateInput className="flex h-11 w-full items-center rounded-lg border border-border-strong bg-surface-2 px-3.5 font-mono text-ink transition-colors focus-within:border-primary-strong">
        {(segment) => (
          <DateSegment
            segment={segment}
            className="rounded px-0.5 tabular-nums caret-transparent outline-none data-[focused]:bg-accent-soft data-[focused]:text-primary-text data-[placeholder]:text-muted"
          />
        )}
      </DateInput>
    </TimeField>
  );
}
