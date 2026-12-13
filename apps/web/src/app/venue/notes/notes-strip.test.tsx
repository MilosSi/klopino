import { belgradeDateISO } from '@so/contracts';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { renderWithProviders } from '../../../test/render';
import { NotesStrip } from './notes-strip';

vi.mock('../../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const note = (overrides: Partial<Record<string, unknown>> = {}) => ({
  id: '018f6f2a-0000-7000-8000-000000000001',
  body: 'Kifle od juče u kese — po 2 komada.',
  // Today, not a fixed past date: the edit form's date input has min={today},
  // so a stale hardcoded date would fail native range validation as real time
  // moves past it (a recurring date-flake in this suite).
  noteDate: belgradeDateISO(new Date()),
  venues: [{ id: 'v1', name: 'Vračar' }],
  author: { id: 'u1', name: 'Milica J.', role: 'CHAIN_OWNER' },
  canEdit: false,
  canDelete: false,
  createdAt: '2026-07-07T08:00:00.000Z',
  ...overrides,
});

describe('NotesStrip', () => {
  it('renders nothing at all when there are no notes', async () => {
    apiFetchMock.mockResolvedValue([]);
    const { container } = renderWithProviders(<NotesStrip venueId="v1" venues={[]} />);
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('shows body, author with role, and NO action buttons for a reader', async () => {
    apiFetchMock.mockResolvedValue([note()]);
    renderWithProviders(<NotesStrip venueId="v1" venues={[]} />);
    expect(await screen.findByText('Kifle od juče u kese — po 2 komada.')).toBeInTheDocument();
    expect(screen.getByText(/Milica J\./)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows edit and delete buttons per flags; delete asks for confirmation then calls DELETE', async () => {
    apiFetchMock.mockResolvedValue([note({ canEdit: true, canDelete: true })]);
    renderWithProviders(<NotesStrip venueId="v1" venues={[{ id: 'v1', name: 'Vračar' }]} />);
    await screen.findByText('Kifle od juče u kese — po 2 komada.');

    apiFetchMock.mockResolvedValue(undefined);
    await userEvent.click(screen.getByRole('button', { name: 'Obriši napomenu' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Obriši' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        '/venue-notes/018f6f2a-0000-7000-8000-000000000001',
        expect.objectContaining({ method: 'DELETE' }),
      ),
    );
  });

  it('opens edit dialog prefilled with the body and submits a PATCH on save', async () => {
    apiFetchMock.mockResolvedValue([note({ canEdit: true })]);
    renderWithProviders(<NotesStrip venueId="v1" venues={[{ id: 'v1', name: 'Vračar' }]} />);
    await screen.findByText('Kifle od juče u kese — po 2 komada.');

    await userEvent.click(screen.getByRole('button', { name: 'Izmeni napomenu' }));
    expect(
      await screen.findByDisplayValue('Kifle od juče u kese — po 2 komada.'),
    ).toBeInTheDocument();

    apiFetchMock.mockImplementation((_path: string, options?: { method?: string }) =>
      options?.method === 'PATCH'
        ? Promise.resolve(note())
        : Promise.resolve([note({ canEdit: true })]),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Sačuvaj' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        '/venue-notes/018f6f2a-0000-7000-8000-000000000001',
        expect.objectContaining({ method: 'PATCH' }),
      ),
    );
  });
});
