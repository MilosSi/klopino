import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { formatDate } from '../../lib/format';
import {
  currentPeriod,
  formatPeriod,
  periodLockDate,
  recentPeriods,
} from '../../lib/invoice-format';
import { renderWithProviders } from '../../test/render';
import { AdminInvoicesPage } from './invoices-page';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { ApiError, apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const CH1 = '0192f0c0-0000-7000-8000-0000000000c1';
const CH2 = '0192f0c0-0000-7000-8000-0000000000c2';
const CH3 = '0192f0c0-0000-7000-8000-0000000000c3';
const CH4 = '0192f0c0-0000-7000-8000-0000000000c4';
const CH5 = '0192f0c0-0000-7000-8000-0000000000c5';
const IV1 = '0192f0c0-0000-7000-8000-0000000000f1';
const IV2 = '0192f0c0-0000-7000-8000-0000000000f2';
const IV3 = '0192f0c0-0000-7000-8000-0000000000f3';
const IV4 = '0192f0c0-0000-7000-8000-0000000000f4';
const IV5 = '0192f0c0-0000-7000-8000-0000000000f5';

const PERIOD = '2026-07';
const MINUS = '−';
const fmtInt = (value: number) => new Intl.NumberFormat('sr-Latn-RS').format(value);

/** A jul 2026 list as the admin envelope wire shape. */
const ITEMS = [
  {
    id: IV1,
    chainId: CH1,
    chainName: 'Uzorak d.o.o.',
    venueCount: 3,
    period: PERIOD,
    bagCount: 224,
    feeSum: 8960,
    baseSum: 3000,
    correctionSum: -80,
    total: 11880,
    status: 'DRAFT',
    issuedAt: null,
    paidAt: null,
    dueAt: null,
    openDisputeCount: 0,
  },
  {
    id: IV2,
    chainId: CH2,
    chainName: 'Poslastičarnica Ledena',
    venueCount: 1,
    period: PERIOD,
    bagCount: 44,
    feeSum: 1760,
    baseSum: 500,
    correctionSum: 0,
    total: 2260,
    status: 'DRAFT',
    issuedAt: null,
    paidAt: null,
    dueAt: null,
    openDisputeCount: 0,
  },
  {
    id: IV3,
    chainId: CH3,
    chainName: 'Mlekara Proba a.d.',
    venueCount: 1,
    period: PERIOD,
    bagCount: 96,
    feeSum: 3840,
    baseSum: 1000,
    correctionSum: 0,
    total: 4840,
    status: 'ISSUED',
    issuedAt: '2026-07-27T09:00:00.000Z',
    paidAt: null,
    dueAt: '2026-08-11T09:00:00.000Z',
  },
  {
    id: IV4,
    chainId: CH4,
    chainName: 'Restoran Kalemegdan',
    venueCount: 1,
    period: PERIOD,
    bagCount: 214,
    feeSum: 8560,
    baseSum: 1000,
    correctionSum: -40,
    total: 9520,
    status: 'ISSUED',
    issuedAt: '2026-07-27T09:00:00.000Z',
    paidAt: null,
    dueAt: '2026-08-11T09:00:00.000Z',
  },
  {
    id: IV5,
    chainId: CH5,
    chainName: 'Probni marketi d.o.o.',
    venueCount: 2,
    period: PERIOD,
    bagCount: 302,
    feeSum: 12080,
    baseSum: 2000,
    correctionSum: 0,
    total: 14080,
    status: 'PAID',
    issuedAt: '2026-07-20T09:00:00.000Z',
    paidAt: '2026-07-26T09:00:00.000Z',
    dueAt: '2026-08-04T09:00:00.000Z',
  },
];

const ENVELOPE = {
  items: ITEMS,
  total: 5,
  page: 1,
  pageSize: 12,
  sums: { bagCount: 880, feeSum: 35200, baseSum: 7500, correctionSum: -120, totalSum: 42580 },
  statusCounts: { DRAFT: 2, ISSUED: 2, PAID: 1 },
};

const EMPTY_ENVELOPE = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 12,
  sums: { bagCount: 0, feeSum: 0, baseSum: 0, correctionSum: 0, totalSum: 0 },
  statusCounts: { DRAFT: 0, ISSUED: 0, PAID: 0 },
};

/** The 5b live current-period projection (wire shape). */
const PROJECTION = {
  period: currentPeriod(new Date()),
  items: [
    {
      chainId: CH1,
      chainName: 'Uzorak d.o.o.',
      venueCount: 3,
      bagCount: 120,
      feeSum: 4800,
      projectedBaseSum: 3000,
      correctionSum: -80,
      projectedTotal: 7720,
    },
    {
      chainId: CH2,
      chainName: 'Poslastičarnica Ledena',
      venueCount: 1,
      bagCount: 0,
      feeSum: 0,
      projectedBaseSum: 500,
      correctionSum: 0,
      projectedTotal: 500,
    },
  ],
  sums: {
    bagCount: 120,
    feeSum: 4800,
    projectedBaseSum: 3500,
    correctionSum: -80,
    projectedTotal: 8220,
  },
  computedAt: '2026-07-31T10:00:00.000Z',
};

const EMPTY_PROJECTION = {
  period: currentPeriod(new Date()),
  items: [],
  sums: { bagCount: 0, feeSum: 0, projectedBaseSum: 0, correctionSum: 0, projectedTotal: 0 },
  computedAt: '2026-07-31T10:00:00.000Z',
};

function mockApi(envelope: unknown = ENVELOPE, projection: unknown = EMPTY_PROJECTION) {
  apiFetchMock.mockImplementation(((path: string, options?: { method?: string }) => {
    if (options?.method === 'PATCH') return Promise.resolve(undefined as never);
    const url = new URL(`http://test.local${path}`);
    if (url.pathname === '/admin/invoices/projection') {
      return Promise.resolve(projection as never);
    }
    if (url.pathname === '/admin/invoices') return Promise.resolve(envelope as never);
    return Promise.reject(new Error(`unexpected ${path}`));
  }) as never);
}

function StatementStub() {
  const location = useLocation();
  return <div>{`STATEMENT_STUB ${location.pathname}${location.search}`}</div>;
}

function renderPage(route = `/admin/invoices?period=${PERIOD}`) {
  return renderWithProviders(
    <Routes>
      <Route path="/admin/invoices" element={<AdminInvoicesPage />} />
      <Route path="/admin/invoices/:id" element={<StatementStub />} />
    </Routes>,
    { route },
  );
}

describe('AdminInvoicesPage — invoices list', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi();
  });

  it('renders the heading, draft-count subtitle, period picker and the lock caption', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Fakture' })).toBeInTheDocument();
    expect(await screen.findByText('Obračun po lancu · 2 nacrta')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Period' })).toHaveTextContent('jul 2026.');
    expect(
      screen.getByText(`period se zaključava ${formatDate(periodLockDate(PERIOD), 'sr')}`),
    ).toBeInTheDocument();
  });

  it('renders the status pills from statusCounts (never scoped to the status filter)', async () => {
    // One OVERDUE invoice in scope: envelope total 6 > pill sum 5. With no
    // status filter active „Sve" shows the envelope total — an invoice with a
    // status outside the three pills must never vanish from the count.
    mockApi({ ...ENVELOPE, total: 6 });
    renderPage();
    const all = await screen.findByRole('button', { name: /^Sve\d/ });
    expect(within(all).getByText('6')).toBeInTheDocument();
    expect(all).toHaveAttribute('aria-pressed', 'true');
    const draft = screen.getByRole('button', { name: /^Nacrt\d/ });
    expect(within(draft).getByText('2')).toBeInTheDocument();
    const issued = screen.getByRole('button', { name: /^Izdata\d/ });
    expect(within(issued).getByText('2')).toBeInTheDocument();
    const paid = screen.getByRole('button', { name: /^Plaćena\d/ });
    expect(within(paid).getByText('1')).toBeInTheDocument();
  });

  it('renders rows: venue-count subtitle, sr numbers, real-minus corrections, i18n pills, per-status actions', async () => {
    renderPage();
    expect(await screen.findByText('Uzorak d.o.o.')).toBeInTheDocument();
    expect(screen.getByText('3 lokala')).toBeInTheDocument();
    expect(screen.getAllByText('1 lokal').length).toBe(3);
    expect(screen.getByText('2 lokala')).toBeInTheDocument();
    // Numbers per sr locale.
    expect(screen.getByText(fmtInt(8960))).toBeInTheDocument();
    expect(screen.getByText(fmtInt(11880))).toBeInTheDocument();
    // Corrections: U+2212 minus in danger, em-dash when zero.
    expect(screen.getByText(`${MINUS}${fmtInt(80)}`)).toBeInTheDocument();
    expect(screen.getByText(`${MINUS}${fmtInt(40)}`)).toBeInTheDocument();
    // Status pills through i18n — raw enums must never render.
    expect(screen.queryByText('DRAFT')).not.toBeInTheDocument();
    expect(screen.queryByText('ISSUED')).not.toBeInTheDocument();
    expect(screen.queryByText('PAID')).not.toBeInTheDocument();
    // Row pills + one filter pill each.
    expect(screen.getAllByText('Nacrt').length).toBe(3);
    expect(screen.getAllByText('Izdata').length).toBe(3);
    expect(screen.getAllByText('Plaćena').length).toBe(2);
    // Actions per status: 2 DRAFT → issue, 2 ISSUED → mark-paid, PAID → inert.
    expect(screen.getAllByRole('button', { name: 'Izdaj fakturu' }).length).toBe(2);
    expect(screen.getAllByRole('button', { name: 'Označi plaćenom' }).length).toBe(2);
    // 3 zero-correction cells + 1 inert PAID action cell.
    expect(screen.getAllByText('—').length).toBe(4);
    expect(screen.getByText('1–5 od 5 · 12 po strani')).toBeInTheDocument();
  });

  it('renders the trailing totals row from the envelope sums', async () => {
    renderPage();
    expect(await screen.findByText('Ukupno · jul 2026.')).toBeInTheDocument();
    expect(screen.getByText(fmtInt(880))).toBeInTheDocument();
    expect(screen.getByText(fmtInt(35200))).toBeInTheDocument();
    expect(screen.getByText(fmtInt(7500))).toBeInTheDocument();
    expect(screen.getByText(`${MINUS}${fmtInt(120)}`)).toBeInTheDocument();
    expect(screen.getByText(fmtInt(42580))).toBeInTheDocument();
  });

  it('status pill filters server-side and resets the page', async () => {
    renderPage(`/admin/invoices?period=${PERIOD}&page=2`);
    await screen.findByText('Uzorak d.o.o.');
    await userEvent.click(screen.getByRole('button', { name: /^Nacrt\d/ }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining('status=DRAFT')),
    );
    const call = apiFetchMock.mock.calls.findLast(([path]) =>
      String(path).includes('status=DRAFT'),
    );
    expect(String(call?.[0])).toContain('page=1');
  });

  it('period picker drives the period param and resets the page', async () => {
    renderPage(`/admin/invoices?period=${PERIOD}&page=3`);
    await screen.findByText('Uzorak d.o.o.');
    const target = recentPeriods(new Date(), 12).find((candidate) => candidate !== PERIOD);
    if (!target) throw new Error('no alternative period');
    await userEvent.click(screen.getByRole('combobox', { name: 'Period' }));
    await userEvent.click(await screen.findByRole('option', { name: formatPeriod(target, 'sr') }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining(`period=${target}`)),
    );
    const call = apiFetchMock.mock.calls.findLast(([path]) =>
      String(path).includes(`period=${target}`),
    );
    expect(String(call?.[0])).toContain('page=1');
  });

  it('defaults to the current period and honors the chainId deep link', async () => {
    renderPage(`/admin/invoices?chainId=${CH1}`);
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`period=${currentPeriod(new Date())}`),
      ),
    );
    expect(apiFetchMock).toHaveBeenCalledWith(expect.stringContaining(`chainId=${CH1}`));
  });

  it('row click opens the statement and carries the list params', async () => {
    renderPage(`/admin/invoices?period=${PERIOD}&status=PAID`);
    await userEvent.click(await screen.findByText('Probni marketi d.o.o.'));
    const stub = await screen.findByText(/STATEMENT_STUB/);
    expect(stub.textContent).toContain(`/admin/invoices/${IV5}`);
    expect(stub.textContent).toContain(`period=${PERIOD}`);
    expect(stub.textContent).toContain('status=PAID');
  });

  it('renders the full empty state with the generation note for the CURRENT period when the projection is empty', async () => {
    const current = currentPeriod(new Date());
    mockApi(EMPTY_ENVELOPE, EMPTY_PROJECTION);
    renderPage(`/admin/invoices?period=${current}`);
    expect(
      await screen.findByText(`Nema faktura za ${formatPeriod(current, 'sr')}`),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        `Nacrti se generišu automatski ${formatDate(periodLockDate(current), 'sr')} kada se period zaključa. Do tada su vidljive samo tekuće kese po lancu.`,
      ),
    ).toBeInTheDocument();
  });

  it('renders only the first line for an empty PAST period and never fetches the projection', async () => {
    mockApi(EMPTY_ENVELOPE);
    renderPage('/admin/invoices?period=2000-01');
    expect(
      await screen.findByText(`Nema faktura za ${formatPeriod('2000-01', 'sr')}`),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Nacrti se generišu automatski/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Tekući obračun/)).not.toBeInTheDocument();
    expect(apiFetchMock.mock.calls.some(([path]) => String(path).includes('/projection'))).toBe(
      false,
    );
  });

  it('issue modal: verbatim copy with the recorded adjustments, PATCH issue, closes on success', async () => {
    renderPage();
    await screen.findByText('Uzorak d.o.o.');
    const [issueButton] = screen.getAllByRole('button', { name: 'Izdaj fakturu' });
    if (!issueButton) throw new Error('no issue button');
    await userEvent.click(issueButton);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Izdaj fakturu za jul 2026.?')).toBeInTheDocument();
    expect(within(dialog).getByText(/Uzorak d\.o\.o\./)).toBeInTheDocument();
    expect(within(dialog).getByText(`${fmtInt(11880)} RSD`)).toBeInTheDocument();
    expect(within(dialog).getByText('nepromenljiva', { selector: 'b' })).toBeInTheDocument();
    // Corrections book into the period OPEN AT RESOLUTION TIME — the copy
    // must not pre-compute a concrete period client-side (wrong rule).
    expect(
      within(dialog).getByText(/naredne korekcije idu u tekući obračunski period\./),
    ).toBeInTheDocument();
    // Recorded adjustment: no PDF in MVP.
    expect(
      within(dialog).getByText('Vlasnik dobija e-poštu, a faktura je vidljiva u panelu lanca.'),
    ).toBeInTheDocument();
    // Recorded adjustment: no concrete due date pre-computed client-side.
    expect(within(dialog).getByText('15 dana', { selector: 'b' })).toBeInTheDocument();
    expect(within(dialog).getByText(/od izdavanja\./)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Izdaj fakturu' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/invoices/${IV1}/issue`, {
        method: 'PATCH',
        body: {},
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('maps a 409 INVOICE_TOTAL_MISMATCH to the i18n message inside the modal', async () => {
    apiFetchMock.mockImplementation(((path: string, options?: { method?: string }) => {
      if (options?.method === 'PATCH') {
        return Promise.reject(new ApiError('INVOICE_TOTAL_MISMATCH', 409));
      }
      const url = new URL(`http://test.local${path}`);
      if (url.pathname === '/admin/invoices') return Promise.resolve(ENVELOPE as never);
      return Promise.reject(new Error(`unexpected ${path}`));
    }) as never);
    renderPage();
    await screen.findByText('Uzorak d.o.o.');
    const [issueButton] = screen.getAllByRole('button', { name: 'Izdaj fakturu' });
    if (!issueButton) throw new Error('no issue button');
    await userEvent.click(issueButton);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Izdaj fakturu' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Kontrola ne prolazi — upisani iznos se ne slaže sa preračunom. Pokreni preračun pre izdavanja.',
    );
  });

  it('mark-paid modal: non-danger confirm with chain · total, PATCH mark-paid', async () => {
    renderPage();
    await screen.findByText('Mlekara Proba a.d.');
    const [paidButton] = screen.getAllByRole('button', { name: 'Označi plaćenom' });
    if (!paidButton) throw new Error('no mark-paid button');
    await userEvent.click(paidButton);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Označi fakturu plaćenom?')).toBeInTheDocument();
    expect(within(dialog).getByText(/Mlekara Proba a\.d\./)).toBeInTheDocument();
    expect(within(dialog).getByText(`${fmtInt(4840)} RSD`)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Označi plaćenom' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/invoices/${IV3}/mark-paid`, {
        method: 'PATCH',
        body: {},
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('a chainId deep-link narrows the projection to that chain and drops the sums row', async () => {
    const current = currentPeriod(new Date());
    mockApi(EMPTY_ENVELOPE, { ...PROJECTION, period: current });
    renderPage(`/admin/invoices?period=${current}&chainId=${CH1}`);

    expect(
      await screen.findByText(`Tekući obračun · ${formatPeriod(current, 'sr')}`),
    ).toBeInTheDocument();
    expect(screen.getByText('Uzorak d.o.o.')).toBeInTheDocument();
    // The other chain and the whole-network totals row must NOT render — the
    // server sums cover ALL chains and would lie under a chain filter.
    expect(screen.queryByText('Poslastičarnica Ledena')).not.toBeInTheDocument();
    expect(screen.queryByText(`Ukupno · ${formatPeriod(current, 'sr')}`)).not.toBeInTheDocument();
  });

  it('a status filter with existing current-period invoices never fires the projection fetch', async () => {
    const current = currentPeriod(new Date());
    // Envelope: filtered total 0 (no PAID), but the period HAS invoices (pills).
    mockApi(
      {
        ...ENVELOPE,
        items: [],
        total: 0,
        statusCounts: { DRAFT: 2, ISSUED: 1, PAID: 0 },
      },
      { ...PROJECTION, period: current },
    );
    renderPage(`/admin/invoices?period=${current}&status=PAID`);

    expect(await screen.findByText('Nema faktura za zadate filtere.')).toBeInTheDocument();
    const projectionCalls = apiFetchMock.mock.calls.filter((call) =>
      String(call[0]).startsWith('/admin/invoices/projection'),
    );
    expect(projectionCalls).toHaveLength(0);
  });

  it('renders the LIVE projection instead of the empty state for the current period', async () => {
    const current = currentPeriod(new Date());
    mockApi(EMPTY_ENVELOPE, { ...PROJECTION, period: current });
    renderPage(`/admin/invoices?period=${current}`);

    // Card title + „u toku" chip + the projection caption with the lock date.
    expect(
      await screen.findByText(`Tekući obračun · ${formatPeriod(current, 'sr')}`),
    ).toBeInTheDocument();
    expect(screen.getByText('u toku')).toBeInTheDocument();
    expect(
      screen.getByText(
        `Projekcija — nije faktura. Provizija i korekcije su proknjižene do sada; osnova je projekcija po naplativosti lokala. Nacrt nastaje ${formatDate(periodLockDate(current), 'sr')}.`,
      ),
    ).toBeInTheDocument();

    // Projection-specific columns.
    expect(screen.getByText('Osnova (proj.)')).toBeInTheDocument();
    expect(screen.getByText('Projektovano ukupno')).toBeInTheDocument();

    // Rows: chain name 600 + venue-count sub, sr numbers, real-minus correction.
    expect(screen.getByText('Uzorak d.o.o.')).toBeInTheDocument();
    expect(screen.getByText('3 lokala')).toBeInTheDocument();
    expect(screen.getByText('Poslastičarnica Ledena')).toBeInTheDocument();
    expect(screen.getByText('1 lokal')).toBeInTheDocument();
    // 4.800 appears twice: the row's fee cell AND the sums row (chain 2 adds 0).
    expect(screen.getAllByText(fmtInt(4800)).length).toBe(2);
    expect(screen.getByText(fmtInt(7720))).toBeInTheDocument();
    // −80 appears twice: the row's correction cell AND the sums row.
    expect(screen.getAllByText(`${MINUS}${fmtInt(80)}`).length).toBe(2);

    // Trailing sums row.
    expect(screen.getByText(`Ukupno · ${formatPeriod(current, 'sr')}`)).toBeInTheDocument();
    expect(screen.getByText(fmtInt(3500))).toBeInTheDocument();
    expect(screen.getByText(fmtInt(8220))).toBeInTheDocument();

    // Not an invoice table: no empty state, no status pills, no row actions.
    expect(screen.queryByText(/Nema faktura za/)).not.toBeInTheDocument();
    expect(screen.queryByText('Nacrt')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Izdaj fakturu' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Označi plaćenom' })).not.toBeInTheDocument();
  });

  it('projection rows are not clickable (no invoice exists to open)', async () => {
    const current = currentPeriod(new Date());
    mockApi(EMPTY_ENVELOPE, { ...PROJECTION, period: current });
    renderPage(`/admin/invoices?period=${current}`);
    await userEvent.click(await screen.findByText('Uzorak d.o.o.'));
    expect(screen.queryByText(/STATEMENT_STUB/)).not.toBeInTheDocument();
  });

  it('keeps the normal invoice table when invoices DO exist for the current period', async () => {
    const current = currentPeriod(new Date());
    mockApi(ENVELOPE, { ...PROJECTION, period: current });
    renderPage(`/admin/invoices?period=${current}`);
    expect(await screen.findByText('Uzorak d.o.o.')).toBeInTheDocument();
    // Real invoice table: actions render, the projection card does not.
    expect(screen.getAllByRole('button', { name: 'Izdaj fakturu' }).length).toBe(2);
    expect(screen.queryByText(/Tekući obračun/)).not.toBeInTheDocument();
  });

  it('pluralizes the draft subtitle: 1 nacrt / 5 nacrta', async () => {
    mockApi({ ...ENVELOPE, statusCounts: { DRAFT: 1, ISSUED: 2, PAID: 1 } });
    const first = renderPage();
    expect(await screen.findByText('Obračun po lancu · 1 nacrt')).toBeInTheDocument();
    first.unmount();
    mockApi({ ...ENVELOPE, statusCounts: { DRAFT: 5, ISSUED: 2, PAID: 1 } });
    renderPage();
    expect(await screen.findByText('Obračun po lancu · 5 nacrta')).toBeInTheDocument();
  });
});
