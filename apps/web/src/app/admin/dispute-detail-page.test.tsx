import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { formatDate, formatTime } from '../../lib/format';
import { renderWithProviders } from '../../test/render';
import { AdminDisputeDetailPage } from './dispute-detail-page';

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { ApiError, apiFetch } from '../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const HOUR = 3_600_000;
const ID = '0192f0c0-0000-7000-8000-0000000000d1';

function iso(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

function makeDetail(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    reservationId: '0192f0c0-0000-7000-8000-0000000000e1',
    code: 'SP-4127',
    status: 'OPEN',
    openedAt: '2026-07-25T07:12:00.000Z',
    resolvedBy: null,
    resolvedByName: null,
    resolvedAt: null,
    override: null,
    notes: null,
    buyerDescription:
      'Preuzela sam kesu u 20:10, platila 400 RSD na kasi i dobila račun koji sam okačila.',
    reservationCode: '8821',
    reservationDate: '2026-07-24',
    decisionDeadlineUtc: iso(-(4 * HOUR + 30_000)),
    receiptPhotoUrl: null,
    bagPhotoUrl: null,
    venue: {
      id: '0192f0c0-0000-7000-8000-0000000000a1',
      name: 'Pekara Uzorak',
      address: 'Njegoševa 42',
      chainName: 'Uzorak d.o.o.',
    },
    buyer: {
      name: 'Ana Anić',
      phoneMasked: '+3816•••••12',
      memberSince: '2026-03-12T10:00:00.000Z',
      activeStrikes: 1,
      lostDisputes: 0,
    },
    billing: { bagFee: 40, period: '2026-07', waived: false },
    venueHistory: {
      noShowRate30d: 0.313,
      noShowFlagged: true,
      soldTotal30d: 128,
      noShowCount30d: 40,
      disputesOpen: 2,
      disputesProvenFalse: 1,
      terminationThreshold: 2,
      reliabilityScore: 0.84,
    },
    suf: {
      pib: '106884584',
      windowStartUtc: '2026-07-24T17:30:00.000Z',
      windowEndUtc: '2026-07-24T18:30:00.000Z',
      price: 400,
      fiscalArticleName: null,
    },
    ...overrides,
  };
}

function mockApi(
  detail: Record<string, unknown> = makeDetail(),
  resolveResult: unknown = { ok: true },
  overrideResult: unknown = { ok: true },
) {
  apiFetchMock.mockImplementation((path: string, options?: { method?: string }) => {
    if (path === `/admin/disputes/${ID}` && (!options || options.method === undefined)) {
      return Promise.resolve(detail as never);
    }
    if (
      path === `/admin/disputes/${ID}/resolve-buyer` ||
      path === `/admin/disputes/${ID}/resolve-venue`
    ) {
      return resolveResult instanceof Error
        ? Promise.reject(resolveResult)
        : Promise.resolve(resolveResult as never);
    }
    if (path === `/admin/disputes/${ID}/override`) {
      return overrideResult instanceof Error
        ? Promise.reject(overrideResult)
        : Promise.resolve(overrideResult as never);
    }
    return Promise.reject(new Error(`unexpected ${path}`));
  });
}

/** A resolved-dispute fixture (venue favour by default) for the override tests. */
function makeResolved(overrides: Record<string, unknown> = {}) {
  return makeDetail({
    status: 'RESOLVED_VENUE',
    resolvedBy: '0192f0c0-0000-7000-8000-00000000adad',
    resolvedAt: '2026-07-21T09:24:00.000Z',
    decisionDeadlineUtc: null,
    ...overrides,
  });
}

function renderPage(route = `/admin/disputes/${ID}`) {
  return renderWithProviders(
    <Routes>
      <Route path="/admin/disputes/:id" element={<AdminDisputeDetailPage />} />
      <Route path="/admin/disputes" element={<div>LIST_STUB</div>} />
    </Routes>,
    { route },
  );
}

describe('AdminDisputeDetailPage (dispute detail)', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    mockApi();
  });

  it('renders the header: code, status pill, reported-at line and the overdue SLA pill', async () => {
    renderPage();
    expect(await screen.findByText('SP-4127')).toBeInTheDocument();
    expect(screen.getByText('Otvoren')).toBeInTheDocument();
    const opened = new Date('2026-07-25T07:12:00.000Z');
    expect(
      screen.getByText(`Prijavljen ${formatDate(opened, 'sr')} u ${formatTime(opened, 'sr')}`),
    ).toBeInTheDocument();
    expect(screen.getByText('Rok odluke prekoračen 4 č')).toBeInTheDocument();
  });

  it('renders the reservation context including RZ- code and the „Nije preuzeto" mark', async () => {
    renderPage();
    expect(await screen.findByText('Kontekst rezervacije')).toBeInTheDocument();
    expect(screen.getByText('Pekara Uzorak — Njegoševa 42')).toBeInTheDocument();
    expect(screen.getAllByText('Uzorak d.o.o.').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('RZ-8821')).toBeInTheDocument();
    expect(screen.getByText(formatDate(new Date('2026-07-24T00:00:00'), 'sr'))).toBeInTheDocument();
    const windowText = `${formatTime(new Date('2026-07-24T17:30:00.000Z'), 'sr')} – ${formatTime(new Date('2026-07-24T18:30:00.000Z'), 'sr')}`;
    expect(screen.getByText(windowText)).toBeInTheDocument();
    expect(screen.getByText('400 RSD')).toBeInTheDocument();
    expect(screen.getByText('+3816•••••12')).toBeInTheDocument();
    const marked = screen.getByText('Nije preuzeto');
    expect(marked).toHaveClass('text-danger-ink');
    expect(screen.queryByText('NO_SHOW')).not.toBeInTheDocument();
  });

  it('renders striped placeholders when photo urls are null, plus the QR box with PIB', async () => {
    renderPage();
    expect(await screen.findByText('foto fiskalnog računa')).toBeInTheDocument();
    expect(screen.getByText('foto kese')).toBeInTheDocument();
    expect(screen.getByText('Fiskalni račun')).toBeInTheDocument();
    expect(screen.getByText('obavezno')).toBeInTheDocument();
    expect(screen.getByText('Fotografija kese')).toBeInTheDocument();
    expect(screen.getByText('opciono')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();

    expect(screen.getByText('QR sa računa se proverava ručno')).toBeInTheDocument();
    expect(screen.getByText('PIB: 106884584')).toBeInTheDocument();
    const qr = screen.getByRole('link', { name: /Proveri QR na suf\.purs\.gov\.rs/ });
    expect(qr).toHaveAttribute('href', 'https://suf.purs.gov.rs');
    expect(qr).toHaveAttribute('target', '_blank');
  });

  it('renders presigned photos as images that open in a new tab', async () => {
    mockApi(
      makeDetail({
        receiptPhotoUrl: 'https://cdn.example/receipt.jpg',
        bagPhotoUrl: 'https://cdn.example/bag.jpg',
      }),
    );
    renderPage();
    const receipt = await screen.findByRole('img', { name: 'Fiskalni račun' });
    expect(receipt).toHaveAttribute('src', 'https://cdn.example/receipt.jpg');
    const link = receipt.closest('a');
    expect(link).toHaveAttribute('href', 'https://cdn.example/receipt.jpg');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('img', { name: 'Fotografija kese' })).toBeInTheDocument();
    expect(screen.queryByText('foto fiskalnog računa')).not.toBeInTheDocument();
  });

  it('renders the quoted buyer description with the member footer (sr plurals)', async () => {
    renderPage();
    expect(await screen.findByText(/„Preuzela sam kesu u 20:10/)).toBeInTheDocument();
    const memberDate = formatDate(new Date('2026-03-12T10:00:00.000Z'), 'sr');
    expect(screen.getByText(`Ana Anić · član od ${memberDate}`)).toBeInTheDocument();
    expect(screen.getByText('1 strajk')).toBeInTheDocument();
    expect(screen.getByText('0 izgubljenih sporova')).toBeInTheDocument();
  });

  it('renders „—" when the buyer description is null', async () => {
    mockApi(makeDetail({ buyerDescription: null }));
    renderPage();
    expect(await screen.findByText('Kupčev opis')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
  });

  it('renders the decision card only when OPEN, and the venue history with danger accents', async () => {
    renderPage();
    expect(await screen.findByText('Odluka')).toBeInTheDocument();
    expect(
      screen.getByText('Odluka je konačna, beleži se sa imenom i vremenom i menja fakturu lanca.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /U korist kupca/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /U korist lokala/ })).toBeInTheDocument();

    expect(screen.getByText('Istorija lokala')).toBeInTheDocument();
    const rate = screen.getByText('31,3%');
    expect(rate).toHaveClass('text-danger-ink');
    const proven = screen.getByText('1 / 2');
    expect(proven).toHaveClass('text-danger-ink');
    expect(screen.getByText('0,84')).toBeInTheDocument();
    // proven === 1 → the raskid warning with the chain name.
    expect(
      screen.getByText('Još jedan dokazan lažan spor znači raskid ugovora sa lancem Uzorak d.o.o.'),
    ).toBeInTheDocument();
  });

  it('hides the raskid note when disputesProvenFalse is 0', async () => {
    mockApi(
      makeDetail({
        venueHistory: { ...(makeDetail().venueHistory as object), disputesProvenFalse: 0 } as never,
      }),
    );
    renderPage();
    expect(await screen.findByText('Istorija lokala')).toBeInTheDocument();
    expect(screen.queryByText(/raskid ugovora sa lancem/)).not.toBeInTheDocument();
  });

  it('renders the read-only resolution card for a resolved dispute (no decision buttons, no invented name)', async () => {
    mockApi(
      makeDetail({
        status: 'RESOLVED_BUYER',
        resolvedBy: '0192f0c0-0000-7000-8000-00000000adad',
        resolvedAt: '2026-07-21T09:24:00.000Z',
        notes: 'QR provera potvrdila račun',
        decisionDeadlineUtc: null,
      }),
    );
    renderPage();
    expect(await screen.findByText('Rešen u korist kupca')).toBeInTheDocument();
    // override:null → the override action replaces the mono „bez daljih akcija".
    expect(screen.getByRole('button', { name: 'Promeni odluku' })).toBeInTheDocument();
    expect(screen.queryByText('bez daljih akcija')).not.toBeInTheDocument();
    const resolvedAt = new Date('2026-07-21T09:24:00.000Z');
    expect(
      screen.getByText(
        new RegExp(`Odlučeno ${formatDate(resolvedAt, 'sr')} u ${formatTime(resolvedAt, 'sr')}`),
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/QR provera potvrdila račun/)).toBeInTheDocument();
    // resolvedBy is a userId — never rendered as a name.
    expect(screen.queryByText(/adad/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /U korist kupca/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /U korist lokala/ })).not.toBeInTheDocument();
    // Buyer-favour billing consequence + removed strike.
    expect(screen.getByText('40 RSD za ovu kesu · faktura jul 2026.')).toBeInTheDocument();
    expect(screen.getByText('skinut')).toBeInTheDocument();
    // No SLA pill on resolved disputes.
    expect(screen.queryByText(/Rok odluke/)).not.toBeInTheDocument();
  });

  describe('trial waiver — „Bez naplate (probni period)"', () => {
    it('resolution card: shows the waived note instead of the fee amount when waived', async () => {
      mockApi(
        makeDetail({
          status: 'RESOLVED_BUYER',
          resolvedBy: '0192f0c0-0000-7000-8000-00000000adad',
          resolvedAt: '2026-07-21T09:24:00.000Z',
          decisionDeadlineUtc: null,
          billing: { bagFee: 40, period: '2026-07', waived: true },
        }),
      );
      renderPage();
      expect(await screen.findByText('Rešen u korist kupca')).toBeInTheDocument();
      expect(screen.getByText('Bez naplate (probni period)')).toBeInTheDocument();
      expect(screen.queryByText('40 RSD za ovu kesu · faktura jul 2026.')).not.toBeInTheDocument();
    });

    it('buyer modal: shows the trial row instead of the fee row when waived', async () => {
      mockApi(makeDetail({ billing: { bagFee: 40, period: '2026-07', waived: true } }));
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: /U korist kupca/ }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText(/probnom periodu/)).toBeInTheDocument();
      expect(within(dialog).queryByText(/40 RSD/)).not.toBeInTheDocument();
    });

    it('override modal (to buyer): shows the trial row instead of the fee row when waived', async () => {
      mockApi(makeResolved({ billing: { bagFee: 40, period: '2026-07', waived: true } }));
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Promeni odluku' }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText(/probnom periodu/)).toBeInTheDocument();
      expect(within(dialog).queryByText(/40 RSD/)).not.toBeInTheDocument();
    });
  });

  it('renders the venue-favour resolution without the fee row and with the kept strike', async () => {
    mockApi(
      makeDetail({
        status: 'RESOLVED_VENUE',
        resolvedBy: '0192f0c0-0000-7000-8000-00000000adad',
        resolvedAt: '2026-07-21T09:24:00.000Z',
      }),
    );
    renderPage();
    expect(await screen.findByText('Rešen u korist lokala')).toBeInTheDocument();
    expect(screen.queryByText(/faktura jul 2026/)).not.toBeInTheDocument();
    expect(screen.getByText('ostaje')).toBeInTheDocument();
  });

  it('opens the buyer modal, confirms, and PATCHes resolve-buyer', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /U korist kupca/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Odluka u korist kupca?')).toBeInTheDocument();
    expect(within(dialog).getByText('SP-4127')).toBeInTheDocument();
    expect(within(dialog).getByText('Ana Anić', { exact: false })).toBeInTheDocument();
    expect(within(dialog).getByText(/40 RSD/)).toBeInTheDocument();
    expect(within(dialog).getByText(/1 dokazan lažan spor/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Potvrdi odluku' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/disputes/${ID}/resolve-buyer`, {
        method: 'PATCH',
        body: {},
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('opens the venue modal with the >25% rate bullet and PATCHes resolve-venue', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /U korist lokala/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Odluka u korist lokala?')).toBeInTheDocument();
    expect(within(dialog).getByText(/dokaz kupca se odbacuje/)).toBeInTheDocument();
    expect(within(dialog).getByText(/31,3%/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Potvrdi odluku' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(`/admin/disputes/${ID}/resolve-venue`, {
        method: 'PATCH',
        body: {},
      }),
    );
  });

  it('omits the rate bullet in the venue modal when the rate is at or under 25%', async () => {
    mockApi(
      makeDetail({
        venueHistory: {
          ...(makeDetail().venueHistory as object),
          noShowRate30d: 0.2,
          noShowFlagged: false,
        } as never,
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /U korist lokala/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText(/iznad granice od 25%/)).not.toBeInTheDocument();
  });

  it('shows the i18n conflict message on 409 DISPUTE_NOT_OPEN', async () => {
    mockApi(makeDetail(), new ApiError('DISPUTE_NOT_OPEN', 409));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /U korist kupca/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Potvrdi odluku' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Spor je već rešen.');
  });

  describe('override — „Promeni odluku"', () => {
    it('shows the override action on a resolved dispute with override:null', async () => {
      mockApi(makeResolved());
      renderPage();
      expect(await screen.findByRole('button', { name: 'Promeni odluku' })).toBeInTheDocument();
      expect(screen.queryByText('bez daljih akcija')).not.toBeInTheDocument();
    });

    it('hides any override affordance on an OPEN dispute', async () => {
      renderPage();
      expect(await screen.findByText('Odluka')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Promeni odluku' })).not.toBeInTheDocument();
      expect(screen.queryByText('Odluka promenjena')).not.toBeInTheDocument();
    });

    it('opens the modal with the derived flip RESOLVED_VENUE → buyer favour', async () => {
      mockApi(makeResolved());
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Promeni odluku' }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Promeni odluku spora?')).toBeInTheDocument();
      expect(within(dialog).getByText('SP-4127')).toBeInTheDocument();
      expect(within(dialog).getByText(/Rešen — lokal → Rešen — kupac/)).toBeInTheDocument();
      // to=BUYER consequence rows: fee on the current invoice + priority token.
      expect(within(dialog).getByText(/40 RSD/)).toBeInTheDocument();
      expect(within(dialog).getByText('prioritetni token')).toBeInTheDocument();
      expect(within(dialog).getByText('samo jednom')).toBeInTheDocument();
    });

    it('opens the modal with the derived flip AUTO_RESOLVED_BUYER → venue favour', async () => {
      mockApi(makeResolved({ status: 'AUTO_RESOLVED_BUYER' }));
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Promeni odluku' }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText(/Automatski rešen → Rešen — lokal/)).toBeInTheDocument();
      // to=VENUE consequence rows: storno + restored strike.
      expect(within(dialog).getByText(/Kesa se ponovo vodi kao/)).toBeInTheDocument();
      expect(within(dialog).getByText('vraća strajk')).toBeInTheDocument();
    });

    it('keeps confirm disabled until the trimmed reason is at least 5 chars, then PATCHes override', async () => {
      mockApi(makeResolved());
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Promeni odluku' }));
      const dialog = await screen.findByRole('dialog');
      const confirm = within(dialog).getByRole('button', { name: 'Promeni odluku' });
      expect(confirm).toBeDisabled();
      const reason = within(dialog).getByPlaceholderText(
        'Obrazloženje koje ide u evidenciju spora (obavezno)',
      );
      await userEvent.type(reason, 'QR d');
      expect(confirm).toBeDisabled();
      await userEvent.type(reason, 'okaz naknadno potvrđen');
      expect(confirm).toBeEnabled();
      await userEvent.click(confirm);
      await waitFor(() =>
        expect(apiFetchMock).toHaveBeenCalledWith(`/admin/disputes/${ID}/override`, {
          method: 'PATCH',
          body: { to: 'BUYER', reason: 'QR dokaz naknadno potvrđen' },
        }),
      );
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('renders the override note instead of the action once the override exists', async () => {
      mockApi(
        makeResolved({
          status: 'RESOLVED_VENUE',
          override: {
            overriddenAt: '2026-07-27T10:00:00.000Z',
            statusBeforeOverride: 'RESOLVED_BUYER',
            reason: 'Naknadna QR provera nije prošla',
          },
        }),
      );
      renderPage();
      expect(await screen.findByText('bez daljih akcija')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Promeni odluku' })).not.toBeInTheDocument();
      expect(
        screen.getByText(
          new RegExp(
            `Odluka promenjena · ${formatDate(new Date('2026-07-27T10:00:00.000Z'), 'sr')}`,
          ),
        ),
      ).toBeInTheDocument();
      expect(screen.getByText('Naknadna QR provera nije prošla')).toBeInTheDocument();
      expect(screen.getByText('prvobitno: Rešen — kupac')).toBeInTheDocument();
    });

    it('renders the resolver name when resolvedByName is present', async () => {
      mockApi(makeResolved({ resolvedByName: 'Milica Adminović' }));
      renderPage();
      const resolvedAt = new Date('2026-07-21T09:24:00.000Z');
      expect(
        await screen.findByText(
          new RegExp(
            `Odluka: Milica Adminović · ${formatDate(resolvedAt, 'sr')} u ${formatTime(resolvedAt, 'sr')}`,
          ),
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/Odlučeno /)).not.toBeInTheDocument();
    });

    it('keeps the date-only wording when resolvedByName is null', async () => {
      mockApi(makeResolved());
      renderPage();
      const resolvedAt = new Date('2026-07-21T09:24:00.000Z');
      expect(
        await screen.findByText(
          new RegExp(`Odlučeno ${formatDate(resolvedAt, 'sr')} u ${formatTime(resolvedAt, 'sr')}`),
        ),
      ).toBeInTheDocument();
    });

    it('shows the i18n conflict message on 409 DISPUTE_ALREADY_OVERRIDDEN', async () => {
      mockApi(makeResolved(), { ok: true }, new ApiError('DISPUTE_ALREADY_OVERRIDDEN', 409));
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Promeni odluku' }));
      const dialog = await screen.findByRole('dialog');
      await userEvent.type(
        within(dialog).getByPlaceholderText('Obrazloženje koje ide u evidenciju spora (obavezno)'),
        'Ponovna provera dokaza',
      );
      await userEvent.click(within(dialog).getByRole('button', { name: 'Promeni odluku' }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        'Odluka je već jednom promenjena.',
      );
    });
  });

  it('breadcrumb „Svi sporovi" navigates back to the list preserving the filter', async () => {
    renderPage(`/admin/disputes/${ID}?filter=all`);
    const back = await screen.findByRole('link', { name: /Svi sporovi/ });
    expect(back).toHaveAttribute('href', '/admin/disputes?filter=all');
    await userEvent.click(back);
    expect(await screen.findByText('LIST_STUB')).toBeInTheDocument();
  });
});
