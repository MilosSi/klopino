import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../lib/cn';

const iconButton = cva(
  'inline-flex h-9 w-9 shrink-0 select-none items-center justify-center rounded-[10px] transition-[background-color,opacity,transform] duration-150 ease-out active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 [&_svg]:h-[17px] [&_svg]:w-[17px]',
  {
    variants: {
      variant: {
        neutral: 'border border-border-strong bg-surface text-ink hover:bg-surface-2',
        // Semantic actions are TONAL (soft bg + dark ink) — matches Button.
        danger: 'bg-danger-soft text-danger-ink hover:brightness-[0.97]',
        success: 'bg-success-soft text-success-ink hover:brightness-[0.97]',
      },
    },
    defaultVariants: { variant: 'neutral' },
  },
);

export interface IconButtonProps
  extends
    Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label' | 'title'>,
    VariantProps<typeof iconButton> {
  /** Accessible name AND tooltip — an icon-only control always explains itself. */
  label: string;
  children: ReactNode;
}

/**
 * Square icon-only action (the table-row convention): the
 * icon carries recognition, the label carries meaning via aria-label + title.
 * Never holds text — text buttons are for page-level primary actions.
 */
export function IconButton({
  label,
  variant,
  className,
  type = 'button',
  children,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(iconButton({ variant }), className)}
      {...props}
    >
      {children}
    </button>
  );
}
