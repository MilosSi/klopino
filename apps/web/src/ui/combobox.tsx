import { CaretDown, Check, MagnifyingGlass } from '@phosphor-icons/react';
import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { useState } from 'react';
import { cn } from '../lib/cn';
import type { SelectOption } from './select-menu';

/**
 * Searchable select (v3): pill trigger + popover with a filter input and a
 * token-styled result list (cmdk). For lists that grow — venues, staff…
 * i18n-agnostic: the caller passes the search placeholder and empty text.
 */
export function Combobox({
  id,
  value,
  onValueChange,
  options,
  ariaLabel,
  searchPlaceholder,
  emptyText,
  className,
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: readonly SelectOption[];
  ariaLabel?: string;
  searchPlaceholder: string;
  emptyText: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          className={cn(
            'flex h-10 items-center justify-between gap-2 rounded-[11px] border border-border-strong bg-surface px-3.5 text-sm font-semibold text-ink transition-colors hover:border-primary-strong',
            className,
          )}
        >
          <span className="truncate">{selected?.label ?? ''}</span>
          <CaretDown size={14} aria-hidden="true" className="shrink-0 text-muted" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="zc-lg z-[60] w-[var(--radix-popover-trigger-width)] min-w-56 overflow-hidden rounded-xl border border-border bg-surface"
        >
          <Command>
            <div className="flex items-center gap-2 border-b border-border px-3">
              <MagnifyingGlass size={14} aria-hidden="true" className="shrink-0 text-muted" />
              <Command.Input
                placeholder={searchPlaceholder}
                className="h-10 w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted"
              />
            </div>
            <Command.List className="max-h-64 overflow-y-auto p-1">
              <Command.Empty className="px-3 py-3 text-sm text-muted">{emptyText}</Command.Empty>
              {options.map((option) => (
                <Command.Item
                  key={option.value}
                  value={option.label}
                  onSelect={() => {
                    onValueChange(option.value);
                    setOpen(false);
                  }}
                  className={cn(
                    'flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm text-ink data-[selected=true]:bg-surface-2',
                    option.value === value && 'font-bold text-primary-text',
                  )}
                >
                  {option.label}
                  {option.value === value ? <Check size={14} aria-hidden="true" /> : null}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
