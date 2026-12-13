import {
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';

/* Shared field + button primitives for the auth screens.
 * Tokens come from the surrounding `.zlg` scope (see auth.css); focus rings and
 * hover lifts live in auth.css keyed on the `zlg-*` class hooks below. */

const LABEL_STYLE: React.CSSProperties = {
  display: 'block',
  fontSize: '13px',
  fontWeight: 500,
  color: 'var(--muted)',
  marginBottom: 8,
};

const INPUT_STYLE: React.CSSProperties = {
  width: '100%',
  padding: '13px 15px',
  borderRadius: 11,
  border: '1px solid var(--field-bd)',
  background: 'var(--field)',
  fontFamily: "'Commissioner Variable', sans-serif",
  fontSize: '15px',
  color: 'var(--ink)',
  outline: 'none',
};

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'style'> {
  id: string;
  label: string;
}

/** Labeled text/email input matching the design spec (radius 11, focus ring). */
export function ZlgField({ id, label, ...props }: FieldProps) {
  return (
    <div>
      <label htmlFor={id} style={LABEL_STYLE}>
        {label}
      </label>
      <input id={id} className="zlg-input" style={INPUT_STYLE} {...props} />
    </div>
  );
}

/** Eye / eye-off icons (stroke 1.7, rounded). */
function EyeOffIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 12s3.6-7 10-7c2.1 0 3.9.6 5.4 1.5M22 12s-3.6 7-10 7c-2.1 0-3.9-.6-5.4-1.5" />
      <path d="M9.5 9.5a3.5 3.5 0 0 0 5 5" />
      <path d="M3 3l18 18" />
    </svg>
  );
}
function EyeIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

interface PasswordFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'id' | 'style' | 'type'
> {
  id: string;
  label: string;
  /** Optional affordance rendered to the right of the label (e.g. a forgot link). */
  labelAction?: ReactNode;
}

/** Password input with a trailing eye toggle (flips type + icon). */
export function ZlgPasswordField({ id, label, labelAction, ...props }: PasswordFieldProps) {
  const { t } = useTranslation('venue');
  const [show, setShow] = useState(false);

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          marginBottom: 8,
        }}
      >
        <label htmlFor={id} style={{ ...LABEL_STYLE, marginBottom: 0 }}>
          {label}
        </label>
        {labelAction}
      </div>
      <div style={{ position: 'relative' }}>
        <input
          id={id}
          type={show ? 'text' : 'password'}
          className="zlg-input"
          style={{ ...INPUT_STYLE, padding: '13px 46px 13px 15px' }}
          {...props}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? t('a11y.hidePassword') : t('a11y.showPassword')}
          aria-pressed={show}
          className="zlg-eye"
          style={{
            position: 'absolute',
            right: 7,
            top: '50%',
            transform: 'translateY(-50%)',
            width: 32,
            height: 32,
            border: 'none',
            background: 'transparent',
            color: 'var(--faint)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            borderRadius: 8,
          }}
        >
          {show ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>
    </div>
  );
}

/** The button spinner (zspin) shown while a submit is pending. */
function Spinner() {
  return (
    <span
      style={{
        width: 17,
        height: 17,
        border: '2.5px solid rgba(255,255,255,0.4)',
        borderTopColor: '#fff',
        borderRadius: '50%',
        animation: 'zspin .7s linear infinite',
        display: 'inline-block',
      }}
    />
  );
}

interface PrimaryButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  loading?: boolean;
  loadingLabel: string;
  children: ReactNode;
}

/** Full-width primary submit button (height 50, radius 11) with a loading state. */
export function ZlgPrimaryButton({
  loading = false,
  loadingLabel,
  children,
  disabled,
  ...props
}: PrimaryButtonProps) {
  return (
    <button
      className="zlg-btn-primary"
      disabled={disabled ?? loading}
      aria-busy={loading}
      style={{
        width: '100%',
        height: 50,
        borderRadius: 11,
        border: 'none',
        background: 'var(--primary)',
        color: '#fff',
        fontFamily: "'Commissioner Variable', sans-serif",
        fontSize: '15px',
        fontWeight: 600,
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        boxShadow: '0 2px 6px rgba(196,90,42,0.22)',
      }}
      {...props}
    >
      {loading ? <Spinner /> : null}
      <span>{loading ? loadingLabel : children}</span>
    </button>
  );
}

interface SecondaryButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
}

/** Outline "Nazad na prijavu" button (height 48, radius 11). */
export function ZlgSecondaryButton({ children, ...props }: SecondaryButtonProps) {
  return (
    <button
      className="zlg-btn-secondary"
      style={{
        height: 48,
        padding: '0 26px',
        borderRadius: 11,
        border: '1px solid var(--field-bd)',
        background: 'var(--field)',
        color: 'var(--ink)',
        fontFamily: "'Commissioner Variable', sans-serif",
        fontSize: '14.5px',
        fontWeight: 600,
        cursor: 'pointer',
      }}
      {...props}
    >
      {children}
    </button>
  );
}

/** A heading rendered in our display font (Bitter) — sizes (login 42 / forgot 34 / reset & success 32). */
export function ZlgHeading({
  children,
  size,
  className,
  style,
}: {
  children: ReactNode;
  size: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <h1
      className={className}
      style={{
        fontFamily: "'Bitter Variable', serif",
        fontSize: `${size}px`,
        lineHeight: size >= 42 ? 1.05 : 1.1,
        fontWeight: 600,
        letterSpacing: '-0.02em',
        margin: '0 0 10px',
        ...style,
      }}
    >
      {children}
    </h1>
  );
}

/** Subtitle paragraph (Inter 15, muted) under a heading. */
export function ZlgSubtitle({
  children,
  style,
}: {
  children: ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <p
      style={{
        fontSize: '15px',
        color: 'var(--muted)',
        margin: '0 0 30px',
        lineHeight: 1.55,
        ...style,
      }}
    >
      {children}
    </p>
  );
}

/** Warm inline error/alert note that doesn't break the form layout. */
export function ZlgAlert({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      style={{
        margin: 0,
        borderRadius: 11,
        border: '1px solid rgba(196,90,42,0.25)',
        background: 'rgba(196,90,42,0.08)',
        padding: '11px 14px',
        fontSize: '13.5px',
        fontWeight: 500,
        color: 'var(--primary-d)',
        lineHeight: 1.45,
      }}
    >
      {children}
    </p>
  );
}
