/** Page slice + page count; an out-of-range page clamps to the last one. */
export function paginate<T>(
  rows: readonly T[],
  page: number,
  size: number,
): { rows: T[]; pageCount: number } {
  const pageCount = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, page), pageCount);
  return { rows: rows.slice((current - 1) * size, current * size), pageCount };
}
