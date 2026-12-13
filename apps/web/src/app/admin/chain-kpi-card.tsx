import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export function KpiCard({
  label,
  value,
  sub,
  danger,
  valueClassName,
}: {
  label: string;
  value: ReactNode;
  sub: ReactNode;
  danger?: boolean;
  valueClassName?: string;
}) {
  return (
    <div
      className={cn(
        'rounded-2xl border bg-surface px-[17px] py-[15px]',
        danger ? 'border-danger' : 'border-border',
      )}
    >
      <p
        className={cn(
          'font-mono text-[10px] uppercase tracking-[0.08em]',
          danger ? 'text-danger-ink' : 'text-muted',
        )}
      >
        {label}
      </p>
      <p
        className={cn(
          'mt-1.5 font-display text-[26px] font-bold tabular-nums',
          danger ? 'text-danger-ink' : 'text-ink',
          valueClassName,
        )}
      >
        {value}
      </p>
      <p className="mt-[3px] text-[12.5px] text-muted tabular-nums">{sub}</p>
    </div>
  );
}
