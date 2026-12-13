import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import type {
  VenueNoteCreateRequest,
  VenueNotePage,
  VenueNoteResponse,
  VenueNoteUpdateRequest,
} from '@so/contracts';
import { apiFetch } from './api-client';

export const noteKeys = {
  /** Today's strip for one venue. */
  day: (venueId: string) => ['venues', venueId, 'notes'] as const,
  /** Scoped list — management dialog (from=today) or the history report (no from). */
  scope: (from?: string) => ['venue-notes', from ?? 'all'] as const,
};

/** A note change can affect any venue strip and every scoped list — flush both families. */
async function invalidateNotes(client: QueryClient): Promise<void> {
  await Promise.all([
    client.invalidateQueries({ queryKey: ['venue-notes'] }),
    client.invalidateQueries({
      predicate: (query) => query.queryKey[0] === 'venues' && query.queryKey[2] === 'notes',
    }),
  ]);
}

export function useVenueNotes(venueId: string) {
  return useQuery({
    queryKey: noteKeys.day(venueId),
    queryFn: () => apiFetch<VenueNoteResponse[]>(`/venues/${venueId}/notes`),
  });
}

export function useScopedNotes(from?: string) {
  return useQuery({
    queryKey: noteKeys.scope(from),
    queryFn: async () => {
      // The management dialog / day list is NOT paginated, so it must pull the
      // whole scope in one request. Ask for the schema max page (100) in
      // ascending noteDate order (today-first, matching the dialog's day
      // grouping) so today's notes can't fall off the default 12/desc page.
      const params = new URLSearchParams({ sort: 'noteDate', dir: 'asc', pageSize: '100' });
      if (from !== undefined) params.set('from', from);
      return (await apiFetch<VenueNotePage>(`/venue-notes?${params.toString()}`)).items;
    },
  });
}

export interface NotesReportQuery {
  from?: string;
  to?: string;
  createdFrom?: string;
  createdTo?: string;
  search?: string;
  venueId?: string;
  sort: 'noteDate' | 'createdAt' | 'author';
  dir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

function reportQueryString(query: NotesReportQuery): string {
  const params = new URLSearchParams();
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  if (query.createdFrom) params.set('createdFrom', query.createdFrom);
  if (query.createdTo) params.set('createdTo', query.createdTo);
  if (query.search && query.search.trim() !== '') params.set('search', query.search.trim());
  if (query.venueId) params.set('venueId', query.venueId);
  params.set('sort', query.sort);
  params.set('dir', query.dir);
  params.set('page', String(query.page));
  params.set('pageSize', String(query.pageSize));
  return params.toString();
}

export function useNotesReport(query: NotesReportQuery) {
  return useQuery({
    queryKey: ['venue-notes', 'report', query] as const,
    queryFn: () => apiFetch<VenueNotePage>(`/venue-notes?${reportQueryString(query)}`),
    placeholderData: keepPreviousData,
  });
}

export function useCreateNote() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: VenueNoteCreateRequest) =>
      apiFetch<VenueNoteResponse>('/venue-notes', { method: 'POST', body }),
    onSuccess: () => invalidateNotes(client),
  });
}

export function useUpdateNote(noteId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: VenueNoteUpdateRequest) =>
      apiFetch<VenueNoteResponse>(`/venue-notes/${noteId}`, { method: 'PATCH', body }),
    onSuccess: () => invalidateNotes(client),
  });
}

export function useDeleteNote() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (noteId: string) => apiFetch<void>(`/venue-notes/${noteId}`, { method: 'DELETE' }),
    onSuccess: () => invalidateNotes(client),
  });
}
