import { screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { renderWithProviders } from '../../../test/render';
import { ReportsSection } from './reports-page';

vi.mock('../../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api-client')>();
  return {
    ...actual,
    apiFetch: vi.fn(),
    downloadApiFile: vi.fn(() => Promise.resolve()),
  };
});
import { apiFetch, downloadApiFile } from '../../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);
const downloadApiFileMock = vi.mocked(downloadApiFile);

const CHAIN_ID = '0192f0c0-0000-7000-8000-0000000000c1';
const V1 = '0192f0c0-0000-7000-8000-0000000000a1';

const me = {
  id: '0192f0c0-0000-7000-8000-0000000000e1',
  email: 'owner@x.test',
  name: 'Nikola',
  role: 'CHAIN_OWNER' as const,
  chainId: CHAIN_ID,
  chainName: 'Pekara Primer',
  avatarUrl: null,
  venues: [],
};

function billingItem(type: string, amount: number, id: string) {
  return {
    id: `0192f0c0-0000-7000-8000-0000000000${id}`,
    venueId: V1,
    reservationId: type === 'MONTHLY_FEE' ? null : `0192f0c0-0000-7000-8000-0000000001${id}`,
    type,
    amount,
    period: '2026-07',
  };
}

const statement = [
  billingItem('BAG_FEE', 80, 'b1'),
  billingItem('BAG_FEE', 80, 'b2'),
  billingItem('BAG_FEE', 80, 'b3'),
  billingItem('MONTHLY_FEE', 3000, 'b4'),
];

const invoices = [
  {
    id: '0192f0c0-0000-7000-8000-0000000000f1',
    chainId: CHAIN_ID,
    period: '2026-06',
    total: 12160,
    status: 'PAID',
    number: 'SO-3/2026',
    issuedAt: '2026-07-01T10:00:00.000Z',
    paidAt: '2026-07-03T10:00:00.000Z',
  },
  {
    id: '0192f0c0-0000-7000-8000-0000000000f2',
    chainId: CHAIN_ID,
    period: '2026-07',
    total: 3240,
    status: 'DRAFT',
    number: null,
    issuedAt: null,
    paidAt: null,
  },
];

function mockReports({
  items = statement,
  projectedMonthlyFee = null as number | null,
  chainInvoices = invoices,
} = {}) {
  apiFetchMock.mockImplementation((path: string): Promise<unknown> => {
    if (path.includes('/statement')) return Promise.resolve({ items, projectedMonthlyFee });
    if (path.includes('/invoices')) return Promise.resolve(chainInvoices);
    return Promise.resolve(undefined);
  });
}

beforeEach(() => {
  apiFetchMock.mockReset();
});

describe('ReportsSection — statement (aggregated by type)', () => {
  it('shows the month total and one line per billing type', async () => {
    mockReports();
    renderWithProviders(<ReportsSection venues={[{ id: V1, name: 'Vračar' }]} me={me} />);

    // Total 3×80 + 3000 = 3.240 RSD, big.
    expect(await screen.findByText('3.240')).toBeInTheDocument();
    // Per-type lines: count + sum, translated labels, never raw enums.
    expect(screen.getByText('Naknade po kesi')).toBeInTheDocument();
    expect(screen.getByText('3 × 80')).toBeInTheDocument();
    expect(screen.getByText('Mesečna naknada')).toBeInTheDocument();
    expect(screen.queryByText('BAG_FEE')).not.toBeInTheDocument();
    // No dispute corrections this month → the line is not rendered at all.
    expect(screen.queryByText('Korekcije po sporovima')).not.toBeInTheDocument();

    // The statement was fetched for the current month.
    expect(apiFetchMock).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`/venues/${V1}/statement\\?period=\\d{4}-\\d{2}`)),
    );
  });

  it('shows the empty state for a month with no items', async () => {
    mockReports({ items: [] });
    renderWithProviders(<ReportsSection venues={[{ id: V1, name: 'Vračar' }]} me={me} />);
    expect(await screen.findByText('Nema stavki za izabrani mesec.')).toBeInTheDocument();
  });

  it('a fresh venue shows the projected monthly fee as a line AND inside the total', async () => {
    mockReports({ items: [], projectedMonthlyFee: 1000 });
    renderWithProviders(<ReportsSection venues={[{ id: V1, name: 'Vračar' }]} me={me} />);

    // 0 booked items + 1.000 projected → the big number says 1.000.
    expect(await screen.findByText('1.000')).toBeInTheDocument();
    expect(screen.getByText('Mesečna naknada')).toBeInTheDocument();
    expect(screen.getByText('knjiži se 1. u narednom mesecu')).toBeInTheDocument();
    expect(screen.queryByText('Nema stavki za izabrani mesec.')).not.toBeInTheDocument();
  });

  it('a deactivated idle month projects nothing and stays at 0', async () => {
    mockReports({ items: [], projectedMonthlyFee: null });
    renderWithProviders(<ReportsSection venues={[{ id: V1, name: 'Vračar' }]} me={me} />);
    expect(await screen.findByText('Nema stavki za izabrani mesec.')).toBeInTheDocument();
    expect(screen.queryByText('knjiži se 1. u narednom mesecu')).not.toBeInTheDocument();
  });
});

describe('ReportsSection — chain invoices', () => {
  it('labels the chain-invoices section as whole-chain scope (distinct from the per-venue statement)', async () => {
    mockReports();
    renderWithProviders(<ReportsSection venues={[{ id: V1, name: 'Vračar' }]} me={me} />);

    expect(await screen.findByText('Fakture lanca')).toBeInTheDocument();
    // The subtitle makes the scope explicit so a chain total (all venues)
    // never looks like it contradicts the per-venue statement above.
    expect(screen.getByText('Ceo lanac · svi lokali zajedno')).toBeInTheDocument();
  });

  it('a CHAIN_OWNER sees invoices newest-first with translated status pills', async () => {
    mockReports();
    renderWithProviders(<ReportsSection venues={[{ id: V1, name: 'Vračar' }]} me={me} />);

    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1); // skip header
    expect(rows).toHaveLength(2);
    // Newest first: jul (DRAFT) above jun (PAID).
    expect(rows[0]).toHaveTextContent('jul 2026.');
    expect(rows[0]).toHaveTextContent('U pripremi');
    expect(rows[1]).toHaveTextContent('jun 2026.');
    expect(rows[1]).toHaveTextContent('Plaćena');
    expect(screen.queryByText('PAID')).not.toBeInTheDocument();
  });

  it('ISSUED/PAID rows offer „Preuzmi PDF"; DRAFT does not; click downloads via the chain route', async () => {
    const user = (await import('@testing-library/user-event')).default.setup();
    mockReports();
    renderWithProviders(<ReportsSection venues={[{ id: V1, name: 'Vračar' }]} me={me} />);

    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    // Newest first: jul (DRAFT, no document) above jun (PAID, downloadable).
    expect(
      within(rows[0] as HTMLElement).queryByRole('button', { name: 'Preuzmi PDF' }),
    ).not.toBeInTheDocument();
    const download = within(rows[1] as HTMLElement).getByRole('button', { name: 'Preuzmi PDF' });
    await user.click(download);
    await waitFor(() =>
      expect(downloadApiFileMock).toHaveBeenCalledWith(
        `/chains/${CHAIN_ID}/invoices/0192f0c0-0000-7000-8000-0000000000f1/pdf`,
        'Faktura-SO-3-2026.pdf',
      ),
    );
  });

  it('a VENUE_OWNER never sees the invoices card nor calls the chain endpoint', async () => {
    mockReports();
    renderWithProviders(
      <ReportsSection
        venues={[{ id: V1, name: 'Vračar' }]}
        me={{ ...me, role: 'VENUE_OWNER' as const }}
      />,
    );
    await screen.findByText('3.240');
    expect(screen.queryByText('Fakture lanca')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(apiFetchMock).not.toHaveBeenCalledWith(expect.stringContaining('/invoices'));
    });
  });
});

describe('ReportsSection — sorting and CSV export', () => {
  it('clicking Ukupno sorts by amount; a second click flips direction', async () => {
    const user = (await import('@testing-library/user-event')).default.setup();
    mockReports();
    renderWithProviders(<ReportsSection venues={[{ id: V1, name: 'Vračar' }]} me={me} />);

    const table = await screen.findByRole('table');
    await user.click(within(table).getByRole('button', { name: /Ukupno/ }));
    let rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    // First click: largest first — jun (12.160) above jul (3.240).
    expect(rows[0]).toHaveTextContent('jun 2026.');
    await user.click(within(screen.getByRole('table')).getByRole('button', { name: /Ukupno/ }));
    rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('jul 2026.');
  });

  it('paginates long invoice lists: 12 per page + prev/next', async () => {
    const user = (await import('@testing-library/user-event')).default.setup();
    const many = Array.from({ length: 15 }, (_, index) => {
      const month = String((index % 12) + 1).padStart(2, '0');
      const year = index < 12 ? 2026 : 2025;
      return {
        id: `0192f0c0-0000-7000-8000-0000000010${String(index).padStart(2, '0')}`,
        chainId: CHAIN_ID,
        period: `${year}-${month}`,
        total: 1000 + index,
        status: 'PAID',
        number: `SO-${index + 1}/2026`,
        issuedAt: '2026-07-01T10:00:00.000Z',
        paidAt: '2026-07-03T10:00:00.000Z',
      };
    });
    mockReports({ chainInvoices: many });
    renderWithProviders(<ReportsSection venues={[{ id: V1, name: 'Vračar' }]} me={me} />);

    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(13); // header + 12
    expect(screen.getByText('Strana 1 od 2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sledeća strana' }));
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(4); // header + 3
    expect(screen.getByText('Strana 2 od 2')).toBeInTheDocument();
  });

  it('clicking the Mesec header flips the invoice order', async () => {
    const user = (await import('@testing-library/user-event')).default.setup();
    mockReports();
    renderWithProviders(<ReportsSection venues={[{ id: V1, name: 'Vračar' }]} me={me} />);

    const table = await screen.findByRole('table');
    await user.click(within(table).getByRole('button', { name: /Mesec/ }));
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    // Oldest first after the toggle: jun above jul.
    expect(rows[0]).toHaveTextContent('jun 2026.');
    expect(rows[1]).toHaveTextContent('jul 2026.');
  });

  it('exports the aggregated statement as a semicolon CSV', async () => {
    const user = (await import('@testing-library/user-event')).default.setup();
    const objectUrl = vi.fn((_blob: Blob) => 'blob:x');
    vi.stubGlobal('URL', { ...URL, createObjectURL: objectUrl, revokeObjectURL: vi.fn() });
    mockReports();
    renderWithProviders(<ReportsSection venues={[{ id: V1, name: 'Vračar' }]} me={me} />);

    await screen.findByText('3.240');
    const [statementExport] = screen.getAllByRole('button', { name: 'Izvezi CSV' });
    await user.click(statementExport as HTMLElement);

    expect(objectUrl).toHaveBeenCalledTimes(1);
    const blob = objectUrl.mock.calls[0]?.[0];
    if (!blob) throw new Error('no blob captured');
    const text = await blob.text();
    expect(text).toContain('Naknade po kesi;3;240');
    expect(text).toContain('Ukupno;;3240');
    vi.unstubAllGlobals();
  });
});

describe('ReportsSection — a11y', () => {
  it('has no axe violations in the composed state', async () => {
    mockReports();
    const { container } = renderWithProviders(
      <ReportsSection venues={[{ id: V1, name: 'Vračar' }]} me={me} />,
    );
    await screen.findByText('3.240');
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
