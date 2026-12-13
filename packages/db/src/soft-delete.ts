import { isNull, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

// Soft-delete query helper. A "delete" sets `deletedAt`; reads must exclude
// soft-deleted rows, so `notDeleted(table)` goes into every WHERE.

/** `<table>.deletedAt IS NULL` — the default visibility predicate. */
export function notDeleted(table: { deletedAt: PgColumn }): SQL {
  return isNull(table.deletedAt);
}
