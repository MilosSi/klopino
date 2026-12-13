import { resetPasswordRequestSchema } from '@so/contracts';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../../lib/api-client';
import { useResetPassword } from '../../lib/auth';
import {
  ZlgAlert,
  ZlgHeading,
  ZlgPasswordField,
  ZlgPrimaryButton,
  ZlgSecondaryButton,
  ZlgSubtitle,
} from './auth-fields';
import { AuthShell } from './auth-shell';

const FADE: React.CSSProperties = { animation: 'zfade .45s ease both' };

/** The contract's own minimum — one source of truth, never a hardcoded 10. */
const PASSWORD_MIN = resetPasswordRequestSchema.shape.newPassword.minLength ?? 10;

/**
 * Set a new password from the emailed reset link (`/reset-password?token=`).
 * Renders the same split shell as login, with three in-place states: the form,
 * a success badge, and an invalid/expired-token note (a missing token is treated
 * as invalid). Client-side problems (mismatch, too-short password) say exactly
 * what is wrong; only the server's AUTH_RESET_INVALID may claim a spent link.
 */
export function ResetPasswordScreen() {
  const { t } = useTranslation('venue');
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') ?? '';
  const reset = useResetPassword();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [localError, setLocalError] = useState<'mismatch' | 'tooShort' | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirm) {
      setLocalError('mismatch');
      return;
    }
    // Caught here, not by the contract schema inside the mutation: a schema
    // throw would surface as a generic mutation error and used to render as
    // „link je istekao" — a lie that sends the user back to their inbox.
    if (password.length < PASSWORD_MIN) {
      setLocalError('tooShort');
      return;
    }
    setLocalError(null);
    reset.mutate({ token, newPassword: password });
  }

  /** Only the server's own verdict may claim the link is spent. */
  const expiredLink = reset.error instanceof ApiError && reset.error.code === 'AUTH_RESET_INVALID';

  // No token in the link is equivalent to an invalid/expired one.
  const invalidToken = token.length === 0;

  let body: React.ReactNode;

  if (reset.isSuccess) {
    body = (
      <div style={FADE}>
        <div
          style={{
            width: 54,
            height: 54,
            borderRadius: '50%',
            background: 'var(--green-bg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--green)',
            marginBottom: 22,
            animation: 'zpop .5s cubic-bezier(.2,.8,.3,1.2) both',
          }}
        >
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M4 12.5l5 5 11-12" />
          </svg>
        </div>
        <ZlgHeading size={32} style={{ margin: '0 0 12px' }}>
          {t('reset.successTitle')}
        </ZlgHeading>
        <ZlgSubtitle style={{ maxWidth: 330 }}>{t('reset.success')}</ZlgSubtitle>
        <ZlgSecondaryButton onClick={() => navigate('/login')}>
          {t('reset.toLogin')}
        </ZlgSecondaryButton>
      </div>
    );
  } else if (invalidToken) {
    body = (
      <div style={FADE}>
        <ZlgHeading size={32} style={{ marginBottom: 16 }}>
          {t('reset.title')}
        </ZlgHeading>
        <div style={{ marginBottom: 24 }}>
          <ZlgAlert>{t('errors.AUTH_RESET_INVALID')}</ZlgAlert>
        </div>
        <ZlgSecondaryButton onClick={() => navigate('/login')}>
          {t('reset.toLogin')}
        </ZlgSecondaryButton>
      </div>
    );
  } else {
    body = (
      <div style={FADE}>
        <ZlgHeading size={32}>{t('reset.title')}</ZlgHeading>
        <ZlgSubtitle>{t('reset.subtitle')}</ZlgSubtitle>

        <form onSubmit={handleSubmit} noValidate>
          <div style={{ marginBottom: 20 }}>
            <ZlgPasswordField
              id="reset-password"
              label={t('reset.passwordLabel')}
              name="newPassword"
              autoComplete="new-password"
              minLength={PASSWORD_MIN}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <div style={{ marginBottom: 24 }}>
            <ZlgPasswordField
              id="reset-confirm"
              label={t('reset.confirmLabel')}
              name="confirmPassword"
              autoComplete="new-password"
              minLength={PASSWORD_MIN}
              placeholder="••••••••"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
          </div>

          {localError !== null ? (
            <div style={{ marginBottom: 16 }}>
              <ZlgAlert>
                {localError === 'mismatch'
                  ? t('reset.mismatch')
                  : t('reset.tooShort', { count: PASSWORD_MIN })}
              </ZlgAlert>
            </div>
          ) : null}
          {reset.isError ? (
            <div style={{ marginBottom: 16 }}>
              <ZlgAlert>
                {expiredLink ? t('errors.AUTH_RESET_INVALID') : t('errors.GENERIC')}
              </ZlgAlert>
            </div>
          ) : null}

          <ZlgPrimaryButton
            type="submit"
            loading={reset.isPending}
            loadingLabel={t('reset.submitting')}
          >
            {t('reset.submit')}
          </ZlgPrimaryButton>
        </form>
      </div>
    );
  }

  return <AuthShell>{body}</AuthShell>;
}
