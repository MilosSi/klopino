/** Server-side page size for the Lokali/Lanci tables. */
export const ADMIN_LIST_PAGE_SIZE = 12;

/**
 * JSON wire shape of a contracts type: Date fields arrive as ISO strings.
 * The hooks below revive them at the edge so the rest of the app only ever
 * sees the contracts types (same pattern as `venue-day.ts`).
 */
export type Wire<T> = {
  [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K];
};
