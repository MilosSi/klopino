import type { StaffRole } from '@so/contracts';

/** i18n key for a staff role pill — ADMIN renders as chain owner in the venue panel. */
export function roleLabelKey(role: StaffRole): string {
  return `dialog.roles.${role === 'ADMIN' ? 'CHAIN_OWNER' : role}`;
}
