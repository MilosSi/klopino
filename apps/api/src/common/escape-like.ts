/**
 * Escape LIKE/ILIKE wildcards in a user-supplied needle so `%`/`_` in the
 * query match literally instead of matching everything / any character
 * (postgres default escape char is `\`). Shared by every admin desk that
 * offers a contains-search (buyers, staff).
 */
export const escapeLike = (s: string): string => s.replace(/[\\%_]/g, '\\$&');
