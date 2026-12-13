import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

const button = cva(
  'inline-flex select-none items-center justify-center gap-2 rounded-md font-semibold transition-[background-color,opacity,transform] duration-150 ease-out active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        // The one bold filled CTA — deeper terracotta so white text is AA (5.2:1).
        primary: 'bg-primary-strong text-on-primary hover:opacity-90',
        secondary: 'border border-border-strong bg-surface text-ink hover:bg-surface-2',
        ghost: 'bg-transparent text-muted hover:bg-surface-2 hover:text-ink',
        // Semantic actions are TONAL (soft bg + dark ink) — AA without white-on-saturated.
        success: 'bg-success-soft text-success-ink hover:brightness-[0.97]',
        danger: 'bg-danger-soft text-danger-ink hover:brightness-[0.97]',
      },
      size: {
        sm: 'h-9 px-3 text-sm',
        md: 'h-11 px-4 text-sm', // 44px touch target
        lg: 'h-12 px-5 text-base',
      },
      full: { true: 'w-full' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof button> {}

export function Button({ className, variant, size, full, type = 'button', ...props }: ButtonProps) {
  return (
    <button type={type} className={cn(button({ variant, size, full }), className)} {...props} />
  );
}
