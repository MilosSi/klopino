/**
 * The admin page header: Bitter 30px/600 title with an optional mono
 * uppercase subtitle 7px below — shared by every /admin page.
 */
export function PageHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div>
      <h1 className="font-display text-[30px] font-semibold tracking-[-0.01em] text-ink">
        {title}
      </h1>
      {subtitle ? (
        <p className="mt-[7px] font-mono text-[11px] uppercase tracking-[0.1em] text-muted">
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}
