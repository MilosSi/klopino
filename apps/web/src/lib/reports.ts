import type { InvoiceResponse, StatementResponse } from '@so/contracts';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './api-client';

/** JSON wire shape: Date fields arrive as ISO strings (same idea as venue-day). */
type Wire<T> = {
  [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K];
};

export function parseInvoiceWire(wire: Wire<InvoiceResponse>): InvoiceResponse {
  return {
    ...wire,
    issuedAt: wire.issuedAt === null ? null : new Date(wire.issuedAt),
    paidAt: wire.paidAt === null ? null : new Date(wire.paidAt),
  };
}

export const reportKeys = {
  statement: (venueId: string, period: string) => ['statement', venueId, period] as const,
  invoices: (chainId: string) => ['invoices', chainId] as const,
};

/**
 * The venue's statement for one month: booked items + the projected monthly
 * fee (server-computed with the same rule generation uses) — aggregation of
 * the items happens client-side.
 */
export function useStatement(venueId: string, period: string) {
  return useQuery({
    queryKey: reportKeys.statement(venueId, period),
    queryFn: () => apiFetch<StatementResponse>(`/venues/${venueId}/statement?period=${period}`),
    enabled: venueId !== '' && period !== '',
  });
}

/** Chain invoices — CHAIN_OWNER only (the query never fires for other roles). */
export function useChainInvoices(chainId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: reportKeys.invoices(chainId ?? ''),
    queryFn: async () => {
      const rows = await apiFetch<Wire<InvoiceResponse>[]>(`/chains/${chainId}/invoices`);
      return rows.map(parseInvoiceWire);
    },
    enabled: enabled && chainId !== null,
  });
}
