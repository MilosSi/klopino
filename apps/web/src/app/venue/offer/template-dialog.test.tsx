import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { renderWithProviders } from '../../../test/render';
import { TemplateDialog } from './template-dialog';

function renderDialog() {
  return renderWithProviders(
    <TemplateDialog
      title="Ponuda lanca"
      initial={null}
      pending={false}
      submitError={null}
      onSubmit={vi.fn()}
      onClose={vi.fn()}
    />,
  );
}

describe('TemplateDialog — publish mode toggle', () => {
  it('AUTO (default) shows the weekday chips and the publish-time field, no manual note', () => {
    renderDialog();
    expect(screen.getByText('Dani objavljivanja')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Vreme objave' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Automatski' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('selecting „Ručno" hides the weekday chips and publish-time and shows the manual note', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Ručno' }));

    expect(screen.queryByText('Dani objavljivanja')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Vreme objave' })).not.toBeInTheDocument();
    expect(screen.getByText(/U ručnom režimu se ponuda ne objavljuje sama/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ručno' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('switching back to „Automatski" restores the weekday chips and publish-time', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Ručno' }));
    await user.click(screen.getByRole('button', { name: 'Automatski' }));

    expect(screen.getByText('Dani objavljivanja')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Vreme objave' })).toBeInTheDocument();
  });
});
