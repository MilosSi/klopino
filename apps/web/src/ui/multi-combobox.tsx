import { CaretDown, Check, MagnifyingGlass, Minus } from '@phosphor-icons/react';
import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { useState } from 'react';
import { cn } from '../lib/cn';
import type { SelectOption } from './select-menu';

/**
 * Searchable MULTI-select (the venue-picker convention): pill trigger showing
 * the selected labels, popover with a filter input, toggling items that stay
 * open per pick — closing is done by clicking away or Esc. Same cmdk/popover
 * anatomy as {@link Combobox}; i18n-agnostic (caller passes all texts).
 */
export function MultiCombobox({
  id,
  values,
  onValuesChange,
  options,
  ariaLabel,
  placeholder,
  searchPlaceholder,
  emptyText,
  selectAllLabel,
  className,
}: {
  id?: string;
  values: readonly string[];
  onValuesChange: (values: string[]) => void;
  options: readonly SelectOption[];
  ariaLabel?: string;
  /** Trigger text while nothing is selected. */
  placeholder: string;
  searchPlaceholder: string;
  emptyText: string;
  /** When provided, renders a persistent select-all/clear row atop the list. */
  selectAllLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = options.filter((option) => values.includes(option.value));

  // Deliberate contiguous case-insensitive substring match (cmdk's fuzzy filter
  // is disabled via shouldFilter={false}) so the select-all set exactly matches
  // the shown list.
  const filtered = options.filter((option) =>
    option.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const filteredValues = filtered.map((option) => option.value);
  const allFilteredSelected =
    filtered.length > 0 && filteredValues.every((value) => values.includes(value));
  const someFilteredSelected = filteredValues.some((value) => values.includes(value));
  const selectAllPressed: boolean | 'mixed' = allFilteredSelected
    ? true
    : someFilteredSelected
      ? 'mixed'
      : false;

  const toggle = (value: string) =>
    onValuesChange(
      values.includes(value) ? values.filter((existing) => existing !== value) : [...values, value],
    );

  const toggleAll = () =>
    onValuesChange(
      allFilteredSelected
        ? values.filter((value) => !filteredValues.includes(value))
        : Array.from(new Set([...values, ...filteredValues])),
    );

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          className={cn(
            'flex h-10 w-full items-center justify-between gap-2 rounded-[11px] border border-border-strong bg-surface px-3.5 text-sm font-semibold text-ink transition-colors hover:border-primary-strong',
            className,
          )}
        >
          <span className={cn('truncate', selected.length === 0 && 'font-medium text-muted')}>
            {selected.length === 0
              ? placeholder
              : selected.map((option) => option.label).join(', ')}
          </span>
          <CaretDown size={14} aria-hidden="true" className="shrink-0 text-muted" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          aria-label={ariaLabel}
          className="zc-lg z-[60] w-[var(--radix-popover-trigger-width)] min-w-56 overflow-hidden rounded-xl border border-border bg-surface"
        >
          <Command shouldFilter={false}>
            <div className="flex items-center gap-2 border-b border-border px-3">
              <MagnifyingGlass size={14} aria-hidden="true" className="shrink-0 text-muted" />
              <Command.Input
                value={query}
                onValueChange={setQuery}
                placeholder={searchPlaceholder}
                className="h-10 w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted"
              />
            </div>
            {selectAllLabel && filtered.length > 0 ? (
              <button
                type="button"
                onClick={toggleAll}
                aria-pressed={selectAllPressed}
                className={cn(
                  'flex w-full cursor-pointer items-center justify-between gap-3 border-b border-border px-3 py-2 text-sm text-ink hover:bg-surface-2',
                  (allFilteredSelected || someFilteredSelected) && 'font-bold text-primary-text',
                )}
              >
                {selectAllLabel}
                {allFilteredSelected ? (
                  <Check size={14} aria-hidden="true" />
                ) : someFilteredSelected ? (
                  <Minus size={14} aria-hidden="true" />
                ) : null}
              </button>
            ) : null}
            <Command.List className="max-h-64 overflow-y-auto p-1">
              {filtered.length === 0 ? (
                <div className="px-3 py-3 text-sm text-muted">{emptyText}</div>
              ) : null}
              {filtered.map((option) => {
                const isSelected = values.includes(option.value);
                return (
                  <Command.Item
                    key={option.value}
                    value={option.label}
                    onSelect={() => toggle(option.value)}
                    className={cn(
                      'flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm text-ink data-[selected=true]:bg-surface-2',
                      isSelected && 'font-bold text-primary-text',
                    )}
                  >
                    {option.label}
                    {isSelected ? <Check size={14} aria-hidden="true" /> : null}
                  </Command.Item>
                );
              })}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
