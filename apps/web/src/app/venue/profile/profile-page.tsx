import type { StaffMeResponse } from '@so/contracts';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOutletContext } from 'react-router';
import { ApiError } from '../../../lib/api-client';
import { useChangePassword } from '../../../lib/auth';
import { roleLabelKey } from '../../../lib/role-label';
import { uploadMyAvatar, useUpdateProfile } from '../../../lib/staff';
import { Button } from '../../../ui/button';
import { Field } from '../../../ui/field';
import { AvatarField } from '../avatar-field';
import { ErrorNote } from '../dialog-parts';
import type { VenueShellContext } from '../venue-shell';

/**
 * "Moj profil": every staff role (incl. VENUE_STAFF) edits their own name +
 * photo and changes their password. Backed by the self-only `me` endpoints —
 * no id in the path, so there is no IDOR surface by construction.
 */
export function ProfileSection({ me }: { me: StaffMeResponse }) {
  const { t } = useTranslation('venue');
  return (
    <div className="max-w-2xl space-y-[18px]">
      <header>
        <h1 className="font-display text-[32px] font-semibold tracking-[-0.02em] text-ink">
          {t('profil.title')}
        </h1>
        <p className="mt-1 text-[15px] text-muted">{t('profil.subtitle')}</p>
      </header>
      <ProfileForm me={me} />
      <PasswordForm />
    </div>
  );
}

function ProfileForm({ me }: { me: StaffMeResponse }) {
  const { t } = useTranslation('venue');
  const update = useUpdateProfile();
  const [name, setName] = useState(me.name);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarRemoved, setAvatarRemoved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const ids = { name: useId(), photo: useId() };

  const trimmedName = name.trim();
  const venuesLabel =
    me.venues.length > 0 ? me.venues.map((v) => v.name).join(', ') : t('profil.wholeChain');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFlash(null);
    setUploadError(null);

    let avatarKey: string | null | undefined;
    if (avatarFile) {
      setUploading(true);
      try {
        avatarKey = await uploadMyAvatar(avatarFile);
      } catch (cause) {
        setUploadError(cause);
        return;
      } finally {
        setUploading(false);
      }
    } else if (avatarRemoved && me.avatarUrl !== null) {
      avatarKey = null;
    }

    const body = {
      ...(trimmedName.length > 0 && trimmedName !== me.name ? { name: trimmedName } : {}),
      ...(avatarKey !== undefined ? { avatarKey } : {}),
    };
    if (Object.keys(body).length === 0) return;
    update.mutate(body, { onSuccess: () => setFlash(t('profil.saved')) });
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      aria-label={t('profil.title')}
      className="zc space-y-4 rounded-[20px] border border-border bg-surface px-5 py-5"
    >
      {flash ? (
        <p
          role="status"
          className="rounded-md bg-success-soft px-3 py-2 text-sm font-medium text-success-ink"
        >
          {flash}
        </p>
      ) : null}

      <AvatarField
        id={ids.photo}
        personName={me.name}
        currentUrl={me.avatarUrl}
        file={avatarFile}
        removed={avatarRemoved}
        label={t('profil.photoLabel')}
        note={t('profil.photoNote')}
        chooseLabel={t('profil.photoChoose')}
        removeLabel={t('profil.photoRemove')}
        onPick={(file) => {
          setAvatarFile(file);
          setAvatarRemoved(false);
        }}
        onRemove={() => {
          setAvatarFile(null);
          setAvatarRemoved(true);
        }}
      />

      <Field
        id={ids.name}
        label={t('profil.nameLabel')}
        value={name}
        onChange={(event) => setName(event.target.value)}
        required
      />

      <dl className="space-y-2 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted">{t('profil.emailLabel')}</dt>
          <dd className="font-medium text-ink">{me.email}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted">{t('profil.roleLabel')}</dt>
          <dd className="font-medium text-ink">{t(roleLabelKey(me.role))}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted">{t('profil.chainLabel')}</dt>
          <dd className="font-medium text-ink">{me.chainName ?? '—'}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted">{t('profil.venuesLabel')}</dt>
          <dd className="font-medium text-ink">{venuesLabel}</dd>
        </div>
      </dl>

      <ErrorNote error={uploadError ?? update.error} />
      <div className="flex justify-end">
        <Button
          type="submit"
          variant="primary"
          disabled={uploading || update.isPending || trimmedName.length === 0}
        >
          {uploading || update.isPending ? t('dialog.saving') : t('profil.save')}
        </Button>
      </div>
    </form>
  );
}

function PasswordForm() {
  const { t } = useTranslation('venue');
  const change = useChangePassword();
  const [current, setCurrent] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const titleId = useId();
  const ids = { current: useId(), newPassword: useId(), confirm: useId() };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setFlash(null);
    if (newPassword !== confirm) {
      setMismatch(true);
      change.reset();
      return;
    }
    setMismatch(false);
    change.mutate(
      { currentPassword: current, newPassword },
      {
        onSuccess: () => {
          setFlash(t('profil.passwordChanged'));
          setCurrent('');
          setNewPassword('');
          setConfirm('');
        },
      },
    );
  };

  return (
    <form
      onSubmit={submit}
      aria-labelledby={titleId}
      className="zc space-y-4 rounded-[20px] border border-border bg-surface px-5 py-5"
    >
      <h2 id={titleId} className="font-display text-lg font-semibold text-ink">
        {t('profil.passwordTitle')}
      </h2>

      {flash ? (
        <div className="space-y-1">
          <p
            role="status"
            className="rounded-md bg-success-soft px-3 py-2 text-sm font-medium text-success-ink"
          >
            {flash}
          </p>
          <p className="text-xs text-muted">{t('profil.otherSessionsOut')}</p>
        </div>
      ) : null}

      <Field
        id={ids.current}
        type="password"
        label={t('profil.currentLabel')}
        autoComplete="current-password"
        value={current}
        onChange={(event) => setCurrent(event.target.value)}
        required
      />
      <Field
        id={ids.newPassword}
        type="password"
        label={t('profil.newLabel')}
        autoComplete="new-password"
        minLength={10}
        value={newPassword}
        onChange={(event) => setNewPassword(event.target.value)}
        required
      />
      <Field
        id={ids.confirm}
        type="password"
        label={t('profil.confirmLabel')}
        autoComplete="new-password"
        minLength={10}
        value={confirm}
        onChange={(event) => setConfirm(event.target.value)}
        required
      />

      {mismatch ? (
        <p role="alert" className="text-sm text-danger-ink">
          {t('profil.mismatch')}
        </p>
      ) : null}
      {change.error instanceof ApiError && change.error.code === 'AUTH_INVALID_CREDENTIALS' ? (
        <p role="alert" className="mt-3 text-sm text-danger-ink">
          {t('profil.currentWrong')}
        </p>
      ) : (
        <ErrorNote error={change.error} />
      )}

      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={change.isPending}>
          {change.isPending ? t('dialog.saving') : t('profil.changePassword')}
        </Button>
      </div>
    </form>
  );
}

/** Route wrapper: reachable by every authenticated staff role. */
export function ProfileRoute() {
  const context = useOutletContext<VenueShellContext>();
  if (context.me === undefined) return null;
  return <ProfileSection me={context.me} />;
}
