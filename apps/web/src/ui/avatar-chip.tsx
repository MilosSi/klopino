import { cn } from '../lib/cn';
import { initials } from '../lib/initials';

/** Square avatar: the presigned photo when present, else initials on a soft
 *  brand tint. Display-only (no upload/preview — see AvatarField for that). */
export function AvatarChip({
  name,
  url,
  className,
}: {
  name: string;
  url: string | null;
  className?: string;
}) {
  const box = cn(
    'flex shrink-0 items-center justify-center overflow-hidden bg-primary/10 font-display font-bold text-primary-text',
    className,
  );
  return url !== null ? (
    <img src={url} alt="" className={cn('shrink-0 object-cover', className)} />
  ) : (
    <span aria-hidden="true" className={box}>
      {initials(name)}
    </span>
  );
}
