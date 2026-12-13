import type { InputHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'h-11 w-full rounded-lg border border-border-strong bg-surface-2 px-3.5 text-ink transition-colors placeholder:text-muted focus:border-primary-strong',
        className,
      )}
      {...props}
    />
  );
}
