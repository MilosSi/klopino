import type { StaffMeResponse } from '@so/contracts';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { cn } from '../../lib/cn';
import { AvatarChip } from '../../ui/avatar-chip';

/**
 * Header entry to „Moj profil" — a compact avatar chip shown for every role.
 * For a VENUE_STAFF (no sidebar, no drawer) this is the ONLY way into the
 * profile page. Shows the presigned avatar image when present, else the same
 * initials monogram the sidebar card uses.
 */
export function ProfileButton({ me }: { me: StaffMeResponse }) {
  const { t } = useTranslation('venue');
  return (
    <NavLink
      to="/venue/profile"
      aria-label={t('nav.profile')}
      title={t('nav.profile')}
      className={({ isActive }) =>
        cn(
          'block shrink-0 rounded-full transition-colors',
          isActive ? 'ring-2 ring-primary/40' : '',
        )
      }
    >
      {/* Hover tint lives on the chip: it only paints under the initials — the
          photo covers the box, so there is nothing to hover-highlight there. */}
      <AvatarChip
        name={me.name}
        url={me.avatarUrl}
        className="h-9 w-9 rounded-full text-sm transition-colors hover:bg-primary/15"
      />
    </NavLink>
  );
}
