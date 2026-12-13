import { useEffect, useMemo } from 'react';
import { initials } from '../../lib/initials';
import { Button } from '../../ui/button';

/**
 * Profile-photo field INSIDE the add/edit staff form (never a separate
 * action). Preview (photo → picked file → initials fallback), a native file
 * input limited to the accepted types, and the format note stated exactly
 * where the choice happens. The actual upload runs on form submit.
 */
export function AvatarField({
  id,
  personName,
  currentUrl,
  file,
  removed,
  label,
  note,
  chooseLabel,
  removeLabel,
  onPick,
  onRemove,
}: {
  id: string;
  personName: string;
  currentUrl: string | null;
  file: File | null;
  removed: boolean;
  /** i18n-agnostic: the caller passes all texts (staff photo / chain logo). */
  label: string;
  note: string;
  chooseLabel: string;
  removeLabel: string;
  onPick: (file: File | null) => void;
  onRemove: () => void;
}) {
  const previewUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );
  const shown = removed ? null : (previewUrl ?? currentUrl);

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        {shown ? (
          <img
            src={shown}
            alt=""
            aria-hidden="true"
            className="h-12 w-12 shrink-0 rounded-[12px] object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[12px] bg-primary/10 font-display font-bold text-primary-text"
          >
            {initials(personName)}
          </span>
        )}
        {/* The native input stays for a11y/tests but its browser-locale
            chrome ("Choose File") never shows — the styled label triggers it. */}
        <input
          id={id}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => onPick(event.target.files?.[0] ?? null)}
          className="sr-only"
        />
        <label
          htmlFor={id}
          className="inline-flex h-9 cursor-pointer select-none items-center rounded-md border border-border-strong bg-surface px-3 text-sm font-semibold text-ink transition-colors hover:bg-surface-2"
        >
          {chooseLabel}
        </label>
        {file ? (
          <span className="min-w-0 max-w-[180px] truncate text-sm text-muted">{file.name}</span>
        ) : null}
        {shown ? (
          <Button variant="ghost" size="sm" onClick={onRemove}>
            {removeLabel}
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-muted">{note}</p>
    </div>
  );
}
