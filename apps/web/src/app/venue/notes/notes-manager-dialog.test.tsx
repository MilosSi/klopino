import { belgradeDateISO } from '@so/contracts';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { renderWithProviders } from '../../../test/render';
import { NotesManagerDialog } from './notes-manager-dialog';

vi.mock('../../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api-client')>();
  return { ...actual, apiFetch: vi.fn() };
});
import { apiFetch } from '../../../lib/api-client';
const apiFetchMock = vi.mocked(apiFetch);

const note = (overrides: Partial<Record<string, unknown>> = {}) => ({
  id: '018f6f2a-0000-7000-8000-000000000001',
  body: 'Kifle od juče u kese — po 2 komada.',
  // Today, not a fixed past date — mirrors the date-flake fix in
  // notes-strip.test.tsx (the edit form's date input has min={today}).
  noteDate: belgradeDateISO(new Date()),
  venues: [{ id: 'v1', name: 'Vračar' }],
  author: { id: 'u1', name: 'Milica J.', role: 'CHAIN_OWNER' },
  canEdit: false,
  canDelete: false,
  createdAt: '2026-07-07T08:00:00.000Z',
  ...overrides,
});

describe('NotesManagerDialog', () => {
  it('lists today+upcoming notes and opens the create form', async () => {
    apiFetchMock.mockResolvedValue({ items: [note({ canEdit: true, canDelete: true })], total: 1 });
    renderWithProviders(
      <NotesManagerDialog venues={[{ id: 'v1', name: 'Vračar' }]} onClose={() => {}} />,
    );
    expect(await screen.findByText('Kifle od juče u kese — po 2 komada.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Nova napomena' }));
    expect(await screen.findByLabelText('Tekst napomene')).toBeInTheDocument();
    // Swapped into the same dialog, not a stacked second one: title updates
    // and the list's "Nova napomena" button is gone (only the submit button,
    // "Zakači napomenu", remains).
    expect(await screen.findByRole('heading', { name: 'Nova napomena' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nova napomena' })).not.toBeInTheDocument();
  });

  it('requests the full page (max/asc) so today’s notes can’t fall off the default 12/desc page', async () => {
    apiFetchMock.mockResolvedValue({ items: [note({ canEdit: true, canDelete: true })], total: 1 });
    renderWithProviders(
      <NotesManagerDialog venues={[{ id: 'v1', name: 'Vračar' }]} onClose={() => {}} />,
    );
    await screen.findByText('Kifle od juče u kese — po 2 komada.');
    const url = apiFetchMock.mock.calls[0]?.[0] as string;
    expect(url).toContain('pageSize=100');
    expect(url).toContain('sort=noteDate');
    expect(url).toContain('dir=asc');
  });

  it('submits a new note with body, date and venues', async () => {
    apiFetchMock.mockResolvedValue({ items: [], total: 0 });
    renderWithProviders(
      <NotesManagerDialog venues={[{ id: 'v1', name: 'Vračar' }]} onClose={() => {}} />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Nova napomena' }));
    await userEvent.type(screen.getByLabelText('Tekst napomene'), 'Nova poruka smeni.');
    await userEvent.click(screen.getByRole('combobox', { name: 'Lokali' }));
    await userEvent.click(await screen.findByText('Vračar'));

    apiFetchMock.mockImplementation((_path: string, options?: { method?: string }) =>
      Promise.resolve(options?.method === 'POST' ? note() : { items: [], total: 0 }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Zakači napomenu' }));
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        '/venue-notes',
        expect.objectContaining({
          method: 'POST',
          body: expect.objectContaining({
            body: 'Nova poruka smeni.',
            venueIds: ['v1'],
          }),
        }),
      ),
    );
  });
});
