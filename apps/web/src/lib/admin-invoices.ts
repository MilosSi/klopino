import type {
  AdminInvoiceItem,
  AdminInvoiceListResponse,
  AdminInvoiceProjection,
  AdminInvoiceStatement,
  InvoiceResponse,
} from '@so/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api-client';
import { ADMIN_LIST_PAGE_SIZE, type Wire } from './admin-shared';

// ---- Fakture ----

export interface AdminInvoiceListParams {
  /** Always sent — the UI drives the period (default: the current month). */
  period: string;
  status: 'DRAFT' | 'ISSUED' | 'PAID' | null;
  chainId: string | null;
  page: number;
}

type AdminInvoiceItemWire = Wire<AdminInvoiceItem>;
type AdminInvoiceListResponseWire = Omit<AdminInvoiceListResponse, 'items'> & {
  items: AdminInvoiceItemWire[];
};
type AdminInvoiceStatementWire = Omit<AdminInvoiceStatement, 'invoice' | 'control'> & {
  invoice: AdminInvoiceItemWire;
  control: Wire<AdminInvoiceStatement['control']>;
};

function parseInvoiceItemWire(wire: AdminInvoiceItemWire): AdminInvoiceItem {
  return {
    ...wire,
    issuedAt: wire.issuedAt === null ? null : new Date(wire.issuedAt),
    paidAt: wire.paidAt === null ? null : new Date(wire.paidAt),
    dueAt: wire.dueAt === null ? null : new Date(wire.dueAt),
  };
}

function invoiceListPath(params: AdminInvoiceListParams): string {
  const search = new URLSearchParams();
  search.set('period', params.period);
  if (params.status) search.set('status', params.status);
  if (params.chainId) search.set('chainId', params.chainId);
  search.set('page', String(params.page));
  search.set('pageSize', String(ADMIN_LIST_PAGE_SIZE));
  return `/admin/invoices?${search.toString()}`;
}

/**
 * One server-side page of the Fakture table plus the whole-set `sums` (the
 * „Ukupno" row) and the `statusCounts` behind the filter pills.
 */
export function useAdminInvoiceList(params: AdminInvoiceListParams) {
  return useQuery({
    queryKey: ['admin', 'invoices', 'list', params] as const,
    queryFn: async (): Promise<AdminInvoiceListResponse> => {
      const wire = await apiFetch<AdminInvoiceListResponseWire>(invoiceListPath(params));
      return { ...wire, items: wire.items.map(parseInvoiceItemWire) };
    },
  });
}

type AdminInvoiceProjectionWire = Omit<AdminInvoiceProjection, 'computedAt'> & {
  computedAt: string;
};

/**
 * The live current-period projection per chain („Tekući
 * obračun") — a pure read, never an invoice. Fetched only while `enabled`
 * (current period selected AND the invoice list came back empty), so past
 * periods and generated periods never hit the endpoint.
 */
export function useAdminInvoiceProjection(period: string, enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'invoices', 'projection', period] as const,
    enabled,
    queryFn: async (): Promise<AdminInvoiceProjection> => {
      const wire = await apiFetch<AdminInvoiceProjectionWire>(
        `/admin/invoices/projection?period=${period}`,
      );
      return { ...wire, computedAt: new Date(wire.computedAt) };
    },
  });
}

/** The chain-scoped statement with the reproducibility control block. */
export function useAdminInvoiceStatement(id: string) {
  return useQuery({
    queryKey: ['admin', 'invoices', 'statement', id] as const,
    queryFn: async (): Promise<AdminInvoiceStatement> => {
      const wire = await apiFetch<AdminInvoiceStatementWire>(`/admin/invoices/${id}/statement`);
      return {
        ...wire,
        invoice: parseInvoiceItemWire(wire.invoice),
        control: { ...wire.control, computedAt: new Date(wire.control.computedAt) },
      };
    },
  });
}

/**
 * Settle-time invalidation shared by every invoice mutation: all invoice
 * queries (list pages AND statements) plus the chain views — the chain detail
 * KPI card shows the current-period invoice total.
 */
function useInvalidateInvoices() {
  const client = useQueryClient();
  return async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['admin', 'invoices'] }),
      client.invalidateQueries({ queryKey: ['admin', 'chains'] }),
    ]);
  };
}

/** DRAFT → ISSUED. The API re-runs the reproducibility control and 409s on a mismatch. */
export function useIssueInvoice(id: string) {
  const invalidate = useInvalidateInvoices();
  return useMutation({
    mutationFn: () =>
      apiFetch<Wire<InvoiceResponse>>(`/admin/invoices/${id}/issue`, {
        method: 'PATCH',
        body: {},
      }),
    onSettled: invalidate,
  });
}

/** ISSUED → PAID (payment happens off-platform; the admin records it). */
export function useMarkInvoicePaid(id: string) {
  const invalidate = useInvalidateInvoices();
  return useMutation({
    mutationFn: () =>
      apiFetch<Wire<InvoiceResponse>>(`/admin/invoices/${id}/mark-paid`, {
        method: 'PATCH',
        body: {},
      }),
    onSettled: invalidate,
  });
}

/** Re-run the sum onto a DRAFT total (409 INVOICE_NOT_DRAFT otherwise). */
export function useRecomputeInvoice(id: string) {
  const invalidate = useInvalidateInvoices();
  return useMutation({
    mutationFn: () =>
      apiFetch<AdminInvoiceItemWire>(`/admin/invoices/${id}/recompute`, {
        method: 'PATCH',
        body: {},
      }),
    onSettled: invalidate,
  });
}
