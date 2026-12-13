import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { renderWithProviders } from '../../../test/render';
import { NotesReportSection } from './notes-report-page';

/**
 * Open a DateRangePicker by its trigger `ariaLabel`, then pick the first two
 * enabled days in the visible month (calendar opens on the current month) and
 * complete the range. Day cells carry a stable `data-day="YYYY-MM-DD"` — the
 * same selector the ui picker tests use. Each filter trigger has a unique
 * accessible name (the „Kreirano" range trigger is „Kreirano — opseg"), so it
 * is found directly — no table disambiguation needed.
 */
async function pickTwoDays(
  user: ReturnType<typeof userEvent.setup>,
  triggerName: string,
): Promise<void> {
  const trigger = screen.getByRole('button', { name: triggerName });
  await user.click(trigger);
  const grid = await screen.findByRole('grid');
  const enabledDays: string[] = [];
  grid.querySelectorAll('[data-day]').forEach((cell) => {
    const button = cell.querySelector('.rdp-day_button');
    const day = cell.getAttribute('data-day');
    if (day && button instanceof HTMLButtonElement && !button.disabled) enabledDays.push(day);
  });
  const [first, second] = enabledDays;
  if (first === undefined || second === undefined) {
    throw new Error('calendar has fewer than two enabled days');
  }
  const dayButton = (iso: string): HTMLButtonElement => {
    const button = screen.getByRole('grid').querySelector(`[data-day="${iso}"] .rdp-day_button`);
    if (!(button instanceof HTMLButtonElement)) throw new Error(`day ${iso} is not a button`);
    return button;
  };
  await user.click(dayButton(first));
  await user.click(dayButton(second));
}

vi.mock('../../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const note = (overrides: Partial<Record<string, unknown>> = {}) => ({
  id: '018f6f2a-0000-7000-8000-000000000001',
  body: 'Kifle od juče u kese.',
  noteDate: '2026-07-07',
  venues: [{ id: 'v1', name: 'Vračar' }],
  author: { id: 'u1', name: 'Milica J.', role: 'CHAIN_OWNER' },
  canEdit: false,
  canDelete: false,
  createdAt: '2026-07-07T08:00:00.000Z',
  ...overrides,
});

const VENUES = [
  { id: 'v1', name: 'Vračar' },
  { id: 'v2', name: 'Zemun' },
];

/** GET calls arrive as `apiFetch(url)` with no options; mutations carry a method. */
function envelope(items: ReturnType<typeof note>[], total = items.length) {
  apiFetchMock.mockImplementation((_url: string, options?: { method?: string }) =>
    options?.method ? Promise.resolve(undefined) : Promise.resolve({ items, total }),
  );
}

/** The URL of the most recent GET (envelope fetch). */
function lastGetUrl(): string {
  const calls = apiFetchMock.mock.calls.filter(([, options]) => !options?.method);
  return String(calls[calls.length - 1]?.[0] ?? '');
}

describe('NotesReportSection', () => {
  // Freeze mid-month so the report's `today` and the day-picker's current month
  // are deterministic — on the 1st the „Kreirano" picker (max=today) would show
  // only day 01 enabled and the two-day helper would throw.
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-07-15T09:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders a note with body, author, formatted „Kreirano" and lokali', async () => {
    envelope([
      note({
        body: 'Kifle od juče u kese.',
        author: { id: 'u1', name: 'Milica J.', role: 'CHAIN_OWNER' },
        venues: [{ id: 'v1', name: 'Vračar' }],
      }),
    ]);
    renderWithProviders(<NotesReportSection venues={VENUES} />);

    expect(await screen.findByText('Kifle od juče u kese.')).toBeInTheDocument();
    expect(screen.getByText('Milica J.')).toBeInTheDocument();
    expect(screen.getByText('Vračar')).toBeInTheDocument();

    const expectedCreated = new Intl.DateTimeFormat('sr-Latn-RS', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date('2026-07-07T08:00:00.000Z'));
    expect(screen.getByText(expectedCreated)).toBeInTheDocument();
  });

  it('sends the typed search term to the server', async () => {
    envelope([note()]);
    renderWithProviders(<NotesReportSection venues={VENUES} />);
    await screen.findByText('Kifle od juče u kese.');

    await userEvent.type(screen.getByLabelText('Pretraga napomena'), 'kifle');
    await waitFor(() => expect(lastGetUrl()).toContain('search=kifle'));
  });

  it('sorts server-side when a sortable header is clicked', async () => {
    envelope([note()]);
    renderWithProviders(<NotesReportSection venues={VENUES} />);
    await screen.findByText('Kifle od juče u kese.');

    // Default sort is noteDate desc — clicking „Datum" flips to asc.
    await userEvent.click(screen.getByRole('button', { name: 'Datum' }));
    await waitFor(() => {
      const url = lastGetUrl();
      expect(url).toContain('sort=noteDate');
      expect(url).toContain('dir=asc');
    });

    await userEvent.click(screen.getByRole('button', { name: 'Autor' }));
    await waitFor(() => expect(lastGetUrl()).toContain('sort=author'));

    // The „Kreirano" range filter is now „Kreirano — opseg", so the only button
    // named exactly „Kreirano" is the sortable column header.
    await userEvent.click(screen.getByRole('button', { name: 'Kreirano' }));
    await waitFor(() => expect(lastGetUrl()).toContain('sort=createdAt'));
  });

  it('requests the next page when paging forward', async () => {
    envelope(
      Array.from({ length: 12 }, (_, index) =>
        note({
          id: `018f6f2a-0000-7000-8000-0000000000${String(index).padStart(2, '0')}`,
          body: `Napomena broj ${index}.`,
        }),
      ),
      20,
    );
    renderWithProviders(<NotesReportSection venues={VENUES} />);
    await screen.findByText('Napomena broj 0.');

    await userEvent.click(screen.getByRole('button', { name: 'Sledeća strana' }));
    await waitFor(() => expect(lastGetUrl()).toContain('page=2'));
  });

  it('opens the create dialog from „Nova napomena"', async () => {
    envelope([note()]);
    renderWithProviders(<NotesReportSection venues={VENUES} />);
    await screen.findByText('Kifle od juče u kese.');

    await userEvent.click(screen.getByRole('button', { name: 'Nova napomena' }));
    expect(await screen.findByText('Tekst napomene')).toBeInTheDocument();
  });

  it('shows ✎ only when canEdit and ✕ only when canDelete, and opens the dialogs', async () => {
    envelope([
      note({
        id: '018f6f2a-0000-7000-8000-000000000010',
        body: 'Editable note.',
        canEdit: true,
        canDelete: false,
      }),
      note({
        id: '018f6f2a-0000-7000-8000-000000000011',
        body: 'Deletable note.',
        canEdit: false,
        canDelete: true,
      }),
      note({
        id: '018f6f2a-0000-7000-8000-000000000012',
        body: 'Read only note.',
        canEdit: false,
        canDelete: false,
      }),
    ]);
    renderWithProviders(<NotesReportSection venues={VENUES} />);
    await screen.findByText('Editable note.');

    expect(screen.getAllByRole('button', { name: 'Izmeni napomenu' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Obriši napomenu' })).toHaveLength(1);

    await userEvent.click(screen.getByRole('button', { name: 'Izmeni napomenu' }));
    expect(await screen.findByDisplayValue('Editable note.')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(screen.getByRole('button', { name: 'Obriši napomenu' }));
    expect(
      await screen.findByText('Napomena se uklanja sa svih lokala na koje je zakačena.'),
    ).toBeInTheDocument();
  });

  it('sends createdFrom/createdTo when the „Kreirano" range is picked', async () => {
    const user = userEvent.setup();
    envelope([note()]);
    renderWithProviders(<NotesReportSection venues={VENUES} />);
    await screen.findByText('Kifle od juče u kese.');

    await pickTwoDays(user, 'Kreirano — opseg');
    await waitFor(() => {
      const url = lastGetUrl();
      expect(url).toContain('createdFrom=');
      expect(url).toContain('createdTo=');
    });
  });

  it('filters by venue — picking a venue sends venueId to the server', async () => {
    envelope([note()]);
    renderWithProviders(<NotesReportSection venues={VENUES} />);
    await screen.findByText('Kifle od juče u kese.');

    await userEvent.click(screen.getByRole('combobox', { name: 'Filter po lokalu' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Zemun' }));
    await waitFor(() => expect(lastGetUrl()).toContain('venueId=v2'));
  });

  it('sends from/to (not createdFrom/createdTo) when the „Za kada" range is picked', async () => {
    const user = userEvent.setup();
    envelope([note()]);
    renderWithProviders(<NotesReportSection venues={VENUES} />);
    await screen.findByText('Kifle od juče u kese.');

    await pickTwoDays(user, 'Za kada');
    await waitFor(() => {
      const url = lastGetUrl();
      expect(url).toContain('from=');
      expect(url).toContain('to=');
      // „Za kada" is the noteDate range — never the created range.
      expect(url).not.toContain('createdFrom=');
      expect(url).not.toContain('createdTo=');
    });
  });

  it('shows the no-match text (not the empty-history text) when a filter excludes everything', async () => {
    envelope([], 0);
    renderWithProviders(<NotesReportSection venues={VENUES} />);

    await userEvent.type(screen.getByLabelText('Pretraga napomena'), 'ničega');
    expect(await screen.findByText('Nema rezultata za zadate filtere.')).toBeInTheDocument();
    expect(screen.queryByText('Još nema nijedne napomene.')).not.toBeInTheDocument();
  });

  it('shows the empty-history text when there are no notes at all', async () => {
    envelope([], 0);
    renderWithProviders(<NotesReportSection venues={VENUES} />);
    expect(await screen.findByText('Još nema nijedne napomene.')).toBeInTheDocument();
  });
});
