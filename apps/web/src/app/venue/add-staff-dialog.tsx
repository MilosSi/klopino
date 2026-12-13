import type { StaffRole, VenueResponse } from '@so/contracts';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../lib/api-client';
import { uploadStaffAvatar } from '../../lib/staff';
import { Dialog } from '../../ui/dialog';
import { Field } from '../../ui/field';
import { MultiCombobox } from '../../ui/multi-combobox';
import { AvatarField } from './avatar-field';
import { SelectMenu } from '../../ui/select-menu';
import { DialogFooter, ErrorNote } from './dialog-parts';

/**
 * Create a staff account (POST /users) — shared by the Pregled quick action and
 * the Zaposleni section. Anti-escalation is enforced server-side; the UI only
 * OFFERS what the actor can grant: a chain owner may also mint owners, a
 * venue owner may not mint a chain owner.
 */
export function AddStaffDialog({
  actorRole,
  venues,
  onClose,
  onDone,
}: {
  actorRole: StaffRole;
  venues: Pick<VenueResponse, 'id' | 'name'>[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation('venue');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<StaffRole>('VENUE_STAFF');
  const [venueIds, setVenueIds] = useState<string[]>([]);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const ids = {
    name: useId(),
    email: useId(),
    password: useId(),
    role: useId(),
    venues: useId(),
    avatar: useId(),
  };

  const offeredRoles: StaffRole[] =
    actorRole === 'CHAIN_OWNER'
      ? ['CHAIN_OWNER', 'VENUE_OWNER', 'VENUE_STAFF']
      : ['VENUE_OWNER', 'VENUE_STAFF'];
  const needsVenues = role !== 'CHAIN_OWNER';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const created = await apiFetch<{ id: string }>('/users', {
        method: 'POST',
        body: { name, email, password, role, venueIds: needsVenues ? venueIds : [] },
      });
      // The photo is a field of the SAME form: upload + attach ride the one
      // submit, right after the account exists to own the storage namespace.
      if (avatarFile) {
        const avatarKey = await uploadStaffAvatar(created.id, avatarFile);
        await apiFetch(`/users/${created.id}`, {
          method: 'PATCH',
          body: { avatarKey },
        });
      }
      onDone();
      onClose();
    } catch (cause) {
      setError(cause);
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('dialog.addStaffTitle')}
    >
      <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
        <Field
          id={ids.name}
          label={t('dialog.staffName')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <AvatarField
          id={ids.avatar}
          personName={name}
          currentUrl={null}
          file={avatarFile}
          removed={false}
          label={t('zaposleni.avatar.label')}
          note={t('zaposleni.avatar.note')}
          chooseLabel={t('zaposleni.avatar.choose')}
          removeLabel={t('zaposleni.avatar.remove')}
          onPick={setAvatarFile}
          onRemove={() => setAvatarFile(null)}
        />
        <Field
          id={ids.email}
          label={t('dialog.staffEmail')}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <Field
          id={ids.password}
          label={t('dialog.staffPassword')}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={10}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.role} className="text-sm font-medium text-ink">
            {t('dialog.staffRole')}
          </label>
          <SelectMenu
            id={ids.role}
            value={role}
            onValueChange={(next) => setRole(next as StaffRole)}
            className="w-full"
            options={offeredRoles.map((offered) => ({
              value: offered,
              label: t(`dialog.roles.${offered}`),
            }))}
          />
        </div>
        {needsVenues ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.venues} className="text-sm font-medium text-ink">
              {t('dialog.staffVenues')}
            </label>
            <MultiCombobox
              id={ids.venues}
              values={venueIds}
              onValuesChange={setVenueIds}
              options={venues.map((venue) => ({ value: venue.id, label: venue.name }))}
              ariaLabel={t('dialog.staffVenues')}
              placeholder={t('zaposleni.venuesPlaceholder')}
              searchPlaceholder={t('zaposleni.venueSearch')}
              emptyText={t('zaposleni.noResults')}
              selectAllLabel={t('zaposleni.venuesSelectAll')}
            />
          </div>
        ) : null}
        <ErrorNote error={error} />
        <DialogFooter
          onCancel={onClose}
          submitLabel={t('dialog.addStaffSubmit')}
          pending={pending}
          disabled={needsVenues && venueIds.length === 0}
        />
      </form>
    </Dialog>
  );
}
