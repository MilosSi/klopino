import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { formatDate, formatDateTime } from '../../lib/format';
import { renderWithProviders } from '../../test/render';
import { AdminInvoiceStatementPage } from './invoice-statement-page';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return {
    ...actual,
    apiFetch: vi.fn(),
    downloadApiFile: vi.fn(() => Promise.resolve()),
  };
});
import { ApiError, apiFetch, downloadApiFile } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);
const downloadApiFileMock = vi.mocked(downloadApiFile);

const CH1 = '0192f0c0-0000-7000-8000-0000000000c1';
const IV1 = '0192f0c0-0000-7000-8000-0000000000f1';
const V1 = '0192f0c0-0000-7000-8000-0000000000a1';
const V2 = '0192f0c0-0000-7000-8000-0000000000a2';
const V3 = '0192f0c0-0000-7000-8000-0000000000a3';

const MINUS = '−';
const fmtInt = (value: number) => new Intl.NumberFormat('sr-Latn-RS').format(value);

const COMPUTED_AT = '2026-07-27T08:05:00.000Z';
const ISSUED_AT = '2026-07-27T09:00:00.000Z';
const DUE_AT = '2026-08-11T09:00:00.000Z';
const PAID_AT = '2026-08-05T09:00:00.000Z';

/** A statement as the wire shape, plus a plain correction. */
const BASE = {
  invoice: {
    id: IV1,
    chainId: CH1,
    chainName: 'Uzorak d.o.o.',
    venueCount: 3,
    period: '2026-07',
    bagCount: 224,
    feeSum: 8960,
    baseSum: 3000,
    correctionSum: -120,
    total: 11880,
    status: 'DRAFT',
    number: null,
    issuedAt: null,
    paidAt: null,
    dueAt: null,
    openDisputeCount: 0,
  },
  chain: {
    id: CH1,
    name: 'Uzorak d.o.o.',
    pib: '108452391',
    registrationNumber: '21456789',
    venueCount: 3,
  },
  lines: [
    {
      kind: 'BAGS',
      venueId: V1,
      venueName: 'Pekara Uzorak — centar',
      count: 128,
      unitFee: 40,
      amount: 5120,
      feeModel: 'FIXED',
      percentBp: null,
    },
    {
      kind: 'BAGS',
      venueId: V2,
      venueName: 'Pekara Sunce',
      count: 51,
      unitFee: null,
      amount: 2040,
      feeModel: 'FIXED',
      percentBp: null,
    },
    {
      kind: 'BAGS',
      venueId: V3,
      venueName: 'Pekara Uzorak — Zemun',
      count: 45,
      unitFee: 40,
      amount: 1800,
      feeModel: 'FIXED',
      percentBp: null,
    },
    { kind: 'MONTHLY', venueCount: 3, unitFee: 1000, amount: 3000 },
    {
      kind: 'CORRECTION',
      amount: -40,
      reservationCode: '87109',
      disputeCode: 'SP-4062',
      label: 'DISPUTE',
    },
    {
      kind: 'CORRECTION',
      amount: -40,
      reservationCode: '87110',
      disputeCode: null,
      label: 'OTHER',
    },
    { kind: 'CORRECTION', amount: -40, reservationCode: null, disputeCode: null, label: 'OTHER' },
  ],
  control: { stored: 11880, recomputed: 11880, matches: true, computedAt: COMPUTED_AT },
};

/** Loose wire-shaped override (the fixtures infer literal types otherwise). */
function makeStatement(overrides: {
  invoice?: Record<string, unknown>;
  control?: Record<string, unknown>;
}): unknown {
  return {
    ...BASE,
    invoice: { ...BASE.invoice, ...overrides.invoice },
    control: { ...BASE.control, ...overrides.control },
  };
}

function mockApi(statement: unknown = BASE) {
  apiFetchMock.mockImplementation(((path: string, options?: { method?: string }) => {
    if (options?.method === 'PATCH') return Promise.resolve(undefined as never);
    if (path === `/admin/invoices/${IV1}/statement`) return Promise.resolve(statement as never);
    return Promise.reject(new Error(`unexpected ${path}`));
  }) as never);
}

function renderPage(route = `/admin/invoices/${IV1}?period=2026-07&status=DRAFT`) {
  return renderWithProviders(
    <Routes>
      <Route path="/admin/invoices/:id" element={<AdminInvoiceStatementPage />} />
      <Route path="/admin/invoices" element={<div>LIST_STUB</div>} />
    </Routes>,
    { route },
  );
}

describe('AdminInvoiceStatementPage — statement', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi();
  });

  it('renders breadcrumb (params preserved), header with pill, mono meta and the items table', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Uzorak d.o.o.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Fakture' })).toHaveAttribute(
      'href',
      '/admin/invoices?period=2026-07&status=DRAFT',
    );
    expect(screen.getByText('Nacrt')).toBeInTheDocument();
    expect(screen.queryByText('DRAFT')).not.toBeInTheDocument();
    expect(
      screen.getByText('Period 1.–31. jul 2026. · PIB 108452391 · 3 lokala'),
    ).toBeInTheDocument();
    // BAGS lines with per-venue names, counts and unit fees.
    expect(screen.getByText('Kese · Pekara Uzorak — centar')).toBeInTheDocument();
    expect(screen.getByText('Kese · Pekara Sunce')).toBeInTheDocument();
    expect(screen.getByText('128')).toBeInTheDocument();
    expect(screen.getAllByText('40 RSD').length).toBe(2);
    expect(screen.getByText(`${fmtInt(5120)} RSD`)).toBeInTheDocument();
    // Null unitFee renders an em-dash in the Cena column.
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
    // MONTHLY rolled into one row.
    expect(screen.getByText('Mesečna osnova · 3 lokala')).toBeInTheDocument();
    expect(screen.getByText(`${fmtInt(1000)} RSD`)).toBeInTheDocument();
    expect(screen.getByText(`${fmtInt(3000)} RSD`)).toBeInTheDocument();
    // Corrections: dispute ref, reservation ref and the bare fallback.
    expect(screen.getByText('SP-4062')).toBeInTheDocument();
    expect(screen.getByText(/rešen u korist lokala/)).toBeInTheDocument();
    expect(screen.getByText('RZ-87110')).toBeInTheDocument();
    expect(screen.getByText('Korekcija')).toBeInTheDocument();
    expect(screen.getAllByText(`${MINUS}40 RSD`).length).toBe(6);
    // Grand total row.
    expect(screen.getByText('Ukupno za uplatu')).toBeInTheDocument();
    expect(screen.getByText(`${fmtInt(11880)} RSD`)).toBeInTheDocument();
  });

  it('a PERCENT period prints `15 %` in the Cena column of the BAGS line', async () => {
    const lines = BASE.lines.map((line) =>
      line.kind === 'BAGS'
        ? { ...line, unitFee: null, feeModel: 'PERCENT', percentBp: 1500 }
        : line,
    );
    mockApi({ ...BASE, lines });
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    expect(screen.getAllByText('15 %').length).toBe(3);
    expect(screen.queryByText(/1500/)).not.toBeInTheDocument();
  });

  it('renders the passing control row with both sums and the recompute timestamp', async () => {
    renderPage();
    expect(
      await screen.findByText(
        `Kontrola: preračunato ${fmtInt(11880)} RSD = upisano ${fmtInt(11880)} RSD ✓`,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(`poslednji preračun ${formatDateTime(new Date(COMPUTED_AT), 'sr')}`),
    ).toBeInTheDocument();
  });

  it('DRAFT with passing control: issue flows through the modal to PATCH issue', async () => {
    renderPage();
    const issueButton = await screen.findByRole('button', { name: 'Izdaj fakturu' });
    expect(issueButton).toBeEnabled();
    await userEvent.click(issueButton);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Izdaj fakturu za jul 2026.?')).toBeInTheDocument();
    // The muted dispute reminder is ALWAYS in the modal; with
    // zero open disputes there is no count line.
    expect(
      within(dialog).getByText(
        'Pre izdavanja reši sve otvorene sporove lanca — korekcija iz spora se knjiži u mesec rešavanja, pa bi inače završila na sledećoj fakturi.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/Otvorenih sporova/)).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Izdaj fakturu' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/invoices/${IV1}/issue`, {
        method: 'PATCH',
        body: {},
      }),
    );
  });

  it('open disputes on the chain → warning count line in the issue modal, issuing NOT blocked', async () => {
    mockApi(makeStatement({ invoice: { openDisputeCount: 3 } }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Izdaj fakturu' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Otvorenih sporova: 3')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Izdaj fakturu' })).toBeEnabled();
  });

  it('409 INVOICE_TOTAL_MISMATCH on issue renders the i18n danger message in the modal', async () => {
    apiFetchMock.mockImplementation(((path: string, options?: { method?: string }) => {
      if (options?.method === 'PATCH') {
        return Promise.reject(new ApiError('INVOICE_TOTAL_MISMATCH', 409));
      }
      if (path === `/admin/invoices/${IV1}/statement`) return Promise.resolve(BASE as never);
      return Promise.reject(new Error(`unexpected ${path}`));
    }) as never);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Izdaj fakturu' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Izdaj fakturu' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Kontrola ne prolazi — upisani iznos se ne slaže sa preračunom. Pokreni preračun pre izdavanja.',
    );
  });

  it('failing control on a DRAFT: danger card, disabled issue with caption, ledger anchor, recompute PATCH', async () => {
    mockApi(makeStatement({ control: { stored: 11920, matches: false } }));
    renderPage();
    expect(
      await screen.findByText(
        `Kontrola: preračunato ${fmtInt(11880)} RSD ≠ upisano ${fmtInt(11920)} RSD`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Razlika 40 RSD/)).toBeInTheDocument();
    expect(screen.getByText('ne može izdati', { selector: 'b' })).toBeInTheDocument();
    expect(screen.getByText(/spor rešen posle zaključenja perioda/)).toBeInTheDocument();
    const issueButton = screen.getByRole('button', { name: 'Izdaj fakturu' });
    expect(issueButton).toBeDisabled();
    expect(screen.getByText('kontrola ne prolazi — pokreni preračun')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Otvori evidenciju' })).toHaveAttribute(
      'href',
      '#stavke',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Pokreni preračun' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/invoices/${IV1}/recompute`, {
        method: 'PATCH',
        body: {},
      }),
    );
  });

  it('failing control on an ISSUED invoice renders the text WITHOUT the recompute button', async () => {
    mockApi(
      makeStatement({
        invoice: { status: 'ISSUED', issuedAt: ISSUED_AT, dueAt: DUE_AT },
        control: { stored: 11920, matches: false },
      }),
    );
    renderPage();
    expect(await screen.findByText(/Razlika 40 RSD/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pokreni preračun' })).not.toBeInTheDocument();
  });

  it('ISSUED: due-date line and the mark-paid flow to PATCH mark-paid', async () => {
    mockApi(makeStatement({ invoice: { status: 'ISSUED', issuedAt: ISSUED_AT, dueAt: DUE_AT } }));
    renderPage();
    expect(
      await screen.findByText(`rok plaćanja ${formatDate(new Date(DUE_AT), 'sr')}`),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Izdaj fakturu' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Označi plaćenom' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Označi fakturu plaćenom?')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Označi plaćenom' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/invoices/${IV1}/mark-paid`, {
        method: 'PATCH',
        body: {},
      }),
    );
  });

  it('PAID: mono paid-on line and no lifecycle actions', async () => {
    mockApi(
      makeStatement({
        invoice: { status: 'PAID', issuedAt: ISSUED_AT, dueAt: DUE_AT, paidAt: PAID_AT },
      }),
    );
    renderPage();
    expect(
      await screen.findByText(`plaćena ${formatDate(new Date(PAID_AT), 'sr')}`),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Izdaj fakturu' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Označi plaćenom' })).not.toBeInTheDocument();
  });

  // ── PDF download + document number ─────────────────────────────────

  it('ISSUED: header carries the document number and „Preuzmi PDF" downloads via the admin route', async () => {
    mockApi(
      makeStatement({
        invoice: {
          status: 'ISSUED',
          number: 'SO-12/2026',
          issuedAt: ISSUED_AT,
          dueAt: DUE_AT,
        },
      }),
    );
    renderPage();
    expect(await screen.findByText(/SO-12\/2026/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Preuzmi PDF' }));
    await waitFor(() =>
      expect(downloadApiFileMock).toHaveBeenCalledWith(
        `/admin/invoices/${IV1}/pdf`,
        'Faktura-SO-12-2026.pdf',
      ),
    );
  });

  it('PAID keeps the download button; DRAFT never shows it (no number, no document)', async () => {
    mockApi(
      makeStatement({
        invoice: {
          status: 'PAID',
          number: 'SO-12/2026',
          issuedAt: ISSUED_AT,
          dueAt: DUE_AT,
          paidAt: PAID_AT,
        },
      }),
    );
    const paid = renderPage();
    expect(await screen.findByRole('button', { name: 'Preuzmi PDF' })).toBeInTheDocument();
    paid.unmount();

    mockApi(); // DRAFT base
    renderPage();
    await screen.findByRole('heading', { name: 'Uzorak d.o.o.' });
    expect(screen.queryByRole('button', { name: 'Preuzmi PDF' })).not.toBeInTheDocument();
  });
});
