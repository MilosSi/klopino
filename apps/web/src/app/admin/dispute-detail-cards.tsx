import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { ZoomInIcon } from './icons';

export function CardLabel({ children }: { children: ReactNode }) {
  return (
    <p className="font-mono text-[10.5px] uppercase tracking-[0.09em] text-muted">{children}</p>
  );
}

export function Field({
  label,
  children,
  valueClassName,
}: {
  label: string;
  children: ReactNode;
  valueClassName?: string;
}) {
  return (
    <div>
      <p className="text-[12.5px] text-muted">{label}</p>
      <p className={cn('mt-0.5 font-semibold text-ink', valueClassName)}>{children}</p>
    </div>
  );
}

/** Photo two-up box: presigned image (opens full-size in a new tab) or the striped placeholder. */
export function PhotoBox({
  url,
  placeholder,
  caption,
  chip,
  chipTone,
  zoomLabel,
}: {
  url: string | null;
  placeholder: string;
  caption: string;
  chip: string;
  chipTone: 'danger' | 'neutral';
  zoomLabel: string;
}) {
  return (
    <div>
      <div
        className="relative h-[230px] overflow-hidden rounded-[14px] border border-border-strong"
        style={
          url
            ? undefined
            : {
                backgroundImage:
                  'repeating-linear-gradient(135deg, var(--color-bg) 0 7px, var(--color-surface-2) 7px 14px)',
              }
        }
      >
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={zoomLabel}
            className="block h-full w-full"
          >
            <img src={url} alt={caption} className="h-full w-full object-cover" />
            <span className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-[9px] border border-border bg-surface text-muted">
              <ZoomInIcon />
            </span>
          </a>
        ) : (
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="rounded-lg border border-border bg-surface px-2.5 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted">
              {placeholder}
            </span>
          </span>
        )}
      </div>
      <div className="mt-[9px] flex items-center gap-[7px] text-[13px] font-semibold text-ink">
        {caption}
        <span
          className={cn(
            'rounded-md px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em]',
            chipTone === 'danger'
              ? 'bg-danger-soft text-danger-ink'
              : 'border border-border bg-surface-2 text-muted',
          )}
        >
          {chip}
        </span>
      </div>
    </div>
  );
}

/** One consequence line in a decision modal (✓ / ! / • mark + rich text). */
export function ConsequenceRow({
  mark,
  markClassName,
  children,
}: {
  mark: string;
  markClassName: string;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-[9px]">
      <span className={markClassName}>{mark}</span>
      <span>{children}</span>
    </div>
  );
}
