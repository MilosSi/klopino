import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

/**
 * Modal dialog on Radix primitives, styled to tokens: solid surface, hairline
 * border, plain scrim (no blur/glass). Focus trap, Esc and overlay-close come
 * from Radix. `size="lg"` for content-heavy forms (maps, two-column fields).
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  size = 'md',
  overlayClassName,
  contentClassName,
  titleClassName,
  icon,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  size?: 'md' | 'lg';
  /** Opt-in overlay override (admin scrim). */
  overlayClassName?: string;
  /** Opt-in panel override (admin: 20px radius, border-strong, 24/26 padding). */
  contentClassName?: string;
  /** Opt-in title override (admin: Bitter 21/600). */
  titleClassName?: string;
  /** Opt-in leading icon rendered before the title (admin danger modals). */
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={cn('fixed inset-0 z-40 bg-ink/40', overlayClassName)} />
        <DialogPrimitive.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-surface p-5 shadow-md focus:outline-none',
            size === 'lg' ? 'max-w-2xl' : 'max-w-md',
            contentClassName,
          )}
        >
          {icon ? (
            <div className="flex items-center gap-2.5">
              {icon}
              <DialogPrimitive.Title
                className={cn('font-display text-lg font-bold text-ink', titleClassName)}
              >
                {title}
              </DialogPrimitive.Title>
            </div>
          ) : (
            <DialogPrimitive.Title
              className={cn('font-display text-lg font-bold text-ink', titleClassName)}
            >
              {title}
            </DialogPrimitive.Title>
          )}
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
