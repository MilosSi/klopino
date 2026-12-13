import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useForgotPassword, useLogin } from '../../lib/auth';
import { errorMessageKey } from '../../lib/error-code';
import { useSendCooldown } from '../../lib/send-cooldown';
import {
  ZlgAlert,
  ZlgField,
  ZlgHeading,
  ZlgPasswordField,
  ZlgPrimaryButton,
  ZlgSecondaryButton,
  ZlgSubtitle,
} from './auth-fields';
import { AuthShell } from './auth-shell';

type View = 'login' | 'forgot';

/** Custom 19×19 remember-me checkbox for the „Zapamti me" toggle. */
function CheckIcon() {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#fff"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 12.5l5 5 11-12" />
    </svg>
  );
}

/** Chevron-left for the "Nazad na prijavu" back affordance. */
function ChevronLeft() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M15 19l-7-7 7-7" />
    </svg>
  );
}

const FADE: React.CSSProperties = { animation: 'zfade .45s ease both' };

/**
 * Venue login. Holds the login ⇄ forgot view switch in place (no navigation) plus the forgot-success sub-state. Reachable two ways:
 * `/login` (login view) and `/forgot-password` (forgot view).
 */
export function LoginScreen({ initialView = 'login' }: { initialView?: View }) {
  const { t } = useTranslation('venue');
  const login = useLogin();
  const forgot = useForgotPassword();
  // 60s resend cooldown, persisted so refresh/navigation keeps it ticking.
  const cooldown = useSendCooldown('klopino.forgotSentAt', 60_000);

  const [view, setView] = useState<View>(initialView);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // „Zapamti me": drives the persistent refresh cookie. Default checked.
  const [remember, setRemember] = useState(true);

  // The API always answers 204 for forgot (anti-enumeration): success and error
  // collapse to the same neutral confirmation, never revealing account existence.
  const forgotSent = forgot.isSuccess || forgot.isError;

  function goLogin() {
    setView('login');
    forgot.reset();
  }
  function goForgot() {
    setView('forgot');
  }

  function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    login.mutate({ email, password, rememberMe: remember });
  }
  function handleForgot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Also guard against double-submit while the request is in flight — the
    // cooldown only arms in onSettled, so without this a fast double-click
    // fires a second POST before the first resolves.
    if (cooldown.remaining > 0 || forgot.isPending) return;
    // Anti-enumeration: success and error collapse to the same neutral state,
    // so BOTH arm the cooldown (the request was sent either way).
    forgot.mutate({ email }, { onSettled: cooldown.start });
  }

  return (
    <AuthShell>
      {view === 'login' ? (
        <div style={FADE}>
          <ZlgHeading className="zlg-h1" size={42}>
            {t('login.title')}
          </ZlgHeading>
          <ZlgSubtitle style={{ marginBottom: 36 }}>{t('login.subtitle')}</ZlgSubtitle>

          <form onSubmit={handleLogin} noValidate>
            <div style={{ marginBottom: 20 }}>
              <ZlgField
                id="login-email"
                label={t('login.emailLabel')}
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                placeholder={t('login.emailPlaceholder')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div style={{ marginBottom: 24 }}>
              <ZlgPasswordField
                id="login-password"
                label={t('login.passwordLabel')}
                name="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                labelAction={
                  <button
                    type="button"
                    onClick={goForgot}
                    className="zlg-link"
                    style={{
                      border: 'none',
                      background: 'transparent',
                      cursor: 'pointer',
                      fontFamily: "'Commissioner Variable', sans-serif",
                      fontSize: '13px',
                      fontWeight: 500,
                      color: 'var(--primary)',
                      padding: 0,
                    }}
                  >
                    {t('login.forgotLink')}
                  </button>
                }
              />
            </div>

            <button
              type="button"
              onClick={() => setRemember((r) => !r)}
              aria-pressed={remember}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 10,
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
                padding: 0,
                color: 'var(--ink)',
                fontFamily: "'Commissioner Variable', sans-serif",
                marginBottom: 26,
              }}
            >
              <span
                style={{
                  width: 19,
                  height: 19,
                  borderRadius: 6,
                  border: `1.5px solid ${remember ? 'var(--primary)' : 'var(--field-bd)'}`,
                  background: remember ? 'var(--primary)' : 'var(--field)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all .15s',
                }}
              >
                {remember ? <CheckIcon /> : null}
              </span>
              <span style={{ fontSize: '13.5px', color: 'var(--muted)', fontWeight: 450 }}>
                {t('login.remember')}
              </span>
            </button>

            {login.isError ? (
              <div style={{ marginBottom: 16 }}>
                <ZlgAlert>{t(errorMessageKey(login.error))}</ZlgAlert>
              </div>
            ) : null}

            <ZlgPrimaryButton
              type="submit"
              loading={login.isPending}
              loadingLabel={t('login.submitting')}
            >
              {t('login.submit')}
            </ZlgPrimaryButton>
          </form>
        </div>
      ) : forgotSent ? (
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
            {t('forgot.sentTitle')}
          </ZlgHeading>
          <ZlgSubtitle style={{ maxWidth: 330 }}>{t('forgot.sent')}</ZlgSubtitle>
          <ZlgSecondaryButton onClick={goLogin}>{t('forgot.backToLogin')}</ZlgSecondaryButton>
        </div>
      ) : (
        <div style={FADE}>
          <button
            type="button"
            onClick={goLogin}
            className="zlg-backlink"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              color: 'var(--muted)',
              fontFamily: "'Commissioner Variable', sans-serif",
              fontSize: '13px',
              fontWeight: 500,
              padding: 0,
              marginBottom: 26,
            }}
          >
            <ChevronLeft />
            {t('forgot.backToLogin')}
          </button>

          <ZlgHeading size={34} style={{ lineHeight: 1.08 }}>
            {t('forgot.title')}
          </ZlgHeading>
          <ZlgSubtitle>{t('forgot.subtitle')}</ZlgSubtitle>

          <form onSubmit={handleForgot} noValidate>
            <div style={{ marginBottom: 24 }}>
              <ZlgField
                id="forgot-email"
                label={t('forgot.emailLabel')}
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                placeholder={t('forgot.emailPlaceholder')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <ZlgPrimaryButton
              type="submit"
              loading={forgot.isPending}
              loadingLabel={t('forgot.submitting')}
              disabled={cooldown.remaining > 0 || forgot.isPending}
            >
              {cooldown.remaining > 0
                ? t('forgot.cooldown', { s: cooldown.remaining })
                : t('forgot.submit')}
            </ZlgPrimaryButton>
          </form>
        </div>
      )}
    </AuthShell>
  );
}
