import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { renderWithProviders } from '../../test/render';
import { CancelReasonDialog } from './cancel-reason-dialog';

describe('CancelReasonDialog', () => {
  it('renders all 5 reasons as radio options labeled via i18n, note hidden by default', async () => {
    const onConfirm = vi.fn();
    renderWithProviders(
      <CancelReasonDialog
        onClose={() => {}}
        onConfirm={onConfirm}
        pending={false}
        title="Otkaži rezervaciju"
        confirmLabel="Otkaži rezervaciju"
      />,
    );

    for (const label of [
      'Prodato u lokalu',
      'Lokal je zatvoren',
      'Danas nema viška',
      'Greška osoblja',
      'Drugo',
    ]) {
      expect(screen.getByRole('radio', { name: label })).toBeInTheDocument();
    }
    expect(screen.queryByLabelText('Napomena')).not.toBeInTheDocument();
  });

  it('submits the selected reason with no note for a reason that does not require one', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    renderWithProviders(
      <CancelReasonDialog
        onClose={() => {}}
        onConfirm={onConfirm}
        pending={false}
        title="Otkaži rezervaciju"
        confirmLabel="Otkaži rezervaciju"
      />,
    );

    await user.click(screen.getByRole('radio', { name: 'Lokal je zatvoren' }));
    await user.click(screen.getByRole('button', { name: 'Otkaži rezervaciju' }));

    expect(onConfirm).toHaveBeenCalledWith({ reason: 'VENUE_CLOSED' });
  });

  it('shows the note textarea only when OTHER is selected, and blocks submit until it is filled in', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    renderWithProviders(
      <CancelReasonDialog
        onClose={() => {}}
        onConfirm={onConfirm}
        pending={false}
        title="Otkaži rezervaciju"
        confirmLabel="Otkaži rezervaciju"
      />,
    );

    await user.click(screen.getByRole('radio', { name: 'Drugo' }));
    const note = await screen.findByLabelText('Napomena');
    const submit = screen.getByRole('button', { name: 'Otkaži rezervaciju' });
    expect(submit).toBeDisabled();

    await user.type(note, 'Radnik je pogrešio unos.');
    expect(submit).not.toBeDisabled();

    await user.click(submit);
    expect(onConfirm).toHaveBeenCalledWith({
      reason: 'OTHER',
      note: 'Radnik je pogrešio unos.',
    });
  });

  it('shows the mutation error via ErrorNote when passed', async () => {
    renderWithProviders(
      <CancelReasonDialog
        onClose={() => {}}
        onConfirm={vi.fn()}
        pending={false}
        error={new Error('boom')}
        title="Otkaži rezervaciju"
        confirmLabel="Otkaži rezervaciju"
      />,
    );
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('reopening (unmount → remount) resets to the default reason with the note cleared', async () => {
    const user = userEvent.setup();
    const dialog = (
      <CancelReasonDialog
        onClose={() => {}}
        onConfirm={vi.fn()}
        pending={false}
        title="Otkaži rezervaciju"
        confirmLabel="Potvrdi otkazivanje"
      />
    );
    const { unmount } = renderWithProviders(dialog);

    await user.click(screen.getByRole('radio', { name: 'Drugo' }));
    await user.type(screen.getByLabelText('Napomena'), 'Nešto sasvim drugo.');

    // Close = unmount (the callers render the dialog only while open)…
    unmount();
    // …reopen = a fresh mount: default reason selected, no lingering note.
    renderWithProviders(dialog);

    expect(screen.getByRole('radio', { name: 'Prodato u lokalu' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Drugo' })).not.toBeChecked();
    expect(screen.queryByLabelText('Napomena')).not.toBeInTheDocument();
  });
});
