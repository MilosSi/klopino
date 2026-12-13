import { Backspace, Check, CheckCircle, Phone, QrCode, WarningCircle } from '@phosphor-icons/react';
import type { VenueReservationResponse } from '@so/contracts';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { QrScanButton } from './qr-scan-button';
import { errorMessageKey } from '../../lib/error-code';
import { formatPrice } from '../../lib/format';
import { useConfirmPickup, useReservationLookup, type LookupFilter } from '../../lib/venue-day';
import { statusTone } from './day-logic';

type Mode = 'code' | 'phone';

const KEYPAD: readonly string[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'];

const TONE_PILL: Record<ReturnType<typeof statusTone>, string> = {
  warning: 'bg-warning-soft text-warning-ink',
  success: 'bg-success-soft text-success-ink',
  danger: 'bg-danger-soft text-danger-ink',
  info: 'bg-info-soft text-info-ink',
  neutral: 'bg-surface-2 text-muted',
};

function TabSwitch({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  const { t } = useTranslation('venue');
  const options: { value: Mode; label: string }[] = [
    { value: 'code', label: t('pickup.byCode') },
    { value: 'phone', label: t('pickup.byPhone') },
  ];
  return (
    <div className="flex gap-1 rounded-[11px] border border-border bg-surface-2 p-1" role="group">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={mode === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'h-9 rounded-lg px-4 text-sm transition-colors',
            mode === option.value
              ? 'bg-surface font-bold text-ink shadow-sm'
              : 'font-semibold text-muted hover:text-ink',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Four large code boxes: empty (dashed) / next (accent ring) / filled. */
function CodeBoxes({ code }: { code: string }) {
  const { t } = useTranslation('venue');
  return (
    <div className="flex justify-center gap-3" role="group" aria-label={t('pickup.codeLabel')}>
      {[0, 1, 2, 3].map((index) => {
        const digit = code[index];
        const isNext = index === code.length;
        return (
          <span
            key={index}
            className={cn(
              'flex h-[76px] w-16 items-center justify-center rounded-2xl font-mono text-[38px] font-bold text-ink',
              digit !== undefined
                ? 'zc-lg border-[1.5px] border-border-strong bg-surface'
                : isNext
                  ? 'border-2 border-primary-strong bg-bg'
                  : 'border-[1.5px] border-dashed border-border-strong bg-bg',
            )}
          >
            {digit ?? ''}
          </span>
        );
      })}
    </div>
  );
}

/**
 * "Preuzimanje" register console (v3): four code boxes fed by the on-screen
 * keypad AND the physical keyboard, live match feedback, and a phone-suffix
 * fallback tab (S9). One action, three inputs — confirm stays the job.
 */
export function PickupPanel({ venueId }: { venueId: string }) {
  const { t, i18n } = useTranslation('venue');
  const phoneFieldId = useId();

  const [mode, setMode] = useState<Mode>('code');
  const [code, setCode] = useState('');
  const [phoneValue, setPhoneValue] = useState('');
  const [phoneFilter, setPhoneFilter] = useState<string | null>(null);
  const [justConfirmed, setJustConfirmed] = useState(false);

  const filter: LookupFilter | null =
    mode === 'code'
      ? code.length === 4
        ? { kind: 'code', value: code }
        : null
      : phoneFilter
        ? { kind: 'phoneSuffix', value: phoneFilter }
        : null;

  const lookup = useReservationLookup(venueId, filter);
  const confirm = useConfirmPickup(venueId);

  const results = lookup.data ?? [];
  const codeMatch =
    mode === 'code' && code.length === 4 && lookup.isSuccess ? results[0] : undefined;
  const codeReady = codeMatch !== undefined && codeMatch.status === 'RESERVED';

  const appendDigit = (digit: string) => {
    setJustConfirmed(false);
    confirm.reset();
    setCode((prev) => (prev.length >= 4 ? prev : prev + digit));
  };
  const deleteDigit = () => {
    setJustConfirmed(false);
    confirm.reset();
    setCode((prev) => prev.slice(0, -1));
  };

  const markCollected = (
    reservation: VenueReservationResponse,
    via: 'VENUE_CODE' | 'PHONE_LOOKUP',
  ) => {
    confirm.mutate(
      { reservationId: reservation.id, collectedVia: via },
      {
        onSuccess: () => {
          setJustConfirmed(true);
          setCode('');
          setPhoneValue('');
          setPhoneFilter(null);
        },
      },
    );
  };

  // Physical keyboard entry — the register worker types without touching the
  // screen. Active only on the code tab; ignored while a field has focus.
  useEffect(() => {
    if (mode !== 'code') return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      ) {
        return;
      }
      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault();
        appendDigit(event.key);
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        deleteDigit();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (codeReady && codeMatch && !confirm.isPending) {
          markCollected(codeMatch, 'VENUE_CODE');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const submitPhone = (event: FormEvent) => {
    event.preventDefault();
    const digits = phoneValue.replace(/\D/g, '');
    const suffix = digits.slice(-6);
    if (suffix.length >= 4) setPhoneFilter(suffix);
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    setCode('');
    setPhoneFilter(null);
    setJustConfirmed(false);
    confirm.reset();
  };

  return (
    <div className="zc rounded-[22px] border border-border bg-surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-[38px] w-[38px] items-center justify-center rounded-[11px] bg-primary/10 text-primary-text">
            <QrCode size={19} aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-[19px] font-semibold text-ink">{t('pickup.title')}</h2>
            <p className="text-[12.5px] text-muted">{t('pickupV3.subtitle')}</p>
          </div>
        </div>
        <TabSwitch mode={mode} onChange={switchMode} />
      </div>

      {mode === 'code' ? (
        <div className="mt-5 space-y-4">
          {/* O9/S1: the scan fills the same code state; confirm stays manual. */}
          <div className="flex justify-center">
            <QrScanButton
              onCode={(scanned) => {
                setJustConfirmed(false);
                confirm.reset();
                setCode(scanned);
              }}
            />
          </div>
          <CodeBoxes code={code} />

          {/* Match feedback */}
          {code.length === 4 && lookup.isSuccess ? (
            codeReady && codeMatch ? (
              <div className="animate-rise flex flex-wrap items-center gap-3 rounded-[14px] border border-success/30 bg-success-soft px-4 py-3">
                <CheckCircle size={22} aria-hidden="true" className="shrink-0 text-success-ink" />
                <span className="min-w-0 flex-1">
                  <span className="block font-mono text-sm font-bold tracking-[0.1em] text-ink">
                    {t('pickupV3.found', { code: codeMatch.code })}
                  </span>
                  {/* Kasa: WHICH bag to hand over and what to ring up
                      — krupno, read before tapping „Označi preuzeto". */}
                  <span className="block font-display text-[19px] font-bold text-ink">
                    {`${t(`bagCategory.${codeMatch.category}`)} — ${formatPrice(codeMatch.price, i18n.language)}`}
                  </span>
                  <span className="block text-[12.5px] text-muted">{t('pickupV3.foundLine')}</span>
                </span>
                <button
                  type="button"
                  data-testid="pickup-confirm"
                  onClick={() => markCollected(codeMatch, 'VENUE_CODE')}
                  disabled={confirm.isPending}
                  className="rounded-[12px] bg-success-soft px-4 py-2.5 text-sm font-bold text-success-ink outline outline-1 outline-success/40 transition-transform hover:brightness-[0.97] active:translate-y-px disabled:opacity-50"
                >
                  {confirm.isPending ? t('pickup.confirming') : t('pickupV3.markCollected')}
                </button>
              </div>
            ) : (
              <div className="animate-rise flex items-center gap-3 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-3">
                <WarningCircle size={22} aria-hidden="true" className="shrink-0 text-danger-ink" />
                <span>
                  <span className="block text-sm font-bold text-ink">
                    {t('pickupV3.notFound', { code })}
                  </span>
                  <span className="block text-[12.5px] text-muted">
                    {codeMatch
                      ? t('pickupV3.notWaiting', { status: t(`status.${codeMatch.status}`) })
                      : t('pickupV3.checkDigits')}
                  </span>
                </span>
              </div>
            )
          ) : null}

          {/* Keypad */}
          <div className="mx-auto grid max-w-sm grid-cols-3 gap-2.5">
            {KEYPAD.map((key) =>
              key === '⌫' ? (
                <button
                  key={key}
                  type="button"
                  aria-label={t('pickupV3.keyDelete')}
                  onClick={deleteDigit}
                  className="flex h-[62px] items-center justify-center rounded-[15px] bg-surface-2 text-muted transition-transform hover:text-ink active:translate-y-px active:scale-[0.97]"
                >
                  <Backspace size={24} aria-hidden="true" />
                </button>
              ) : key === '✓' ? (
                <button
                  key={key}
                  type="button"
                  aria-label={t('pickupV3.keyConfirm')}
                  onClick={() => {
                    if (codeReady && codeMatch) markCollected(codeMatch, 'VENUE_CODE');
                  }}
                  disabled={!codeReady || confirm.isPending}
                  className={cn(
                    'flex h-[62px] items-center justify-center rounded-[15px] transition-transform active:translate-y-px active:scale-[0.97]',
                    codeReady
                      ? 'bg-success-soft text-success-ink outline outline-1 outline-success/40'
                      : 'bg-border text-muted',
                  )}
                >
                  <Check size={26} aria-hidden="true" weight="bold" />
                </button>
              ) : (
                <button
                  key={key}
                  type="button"
                  onClick={() => appendDigit(key)}
                  className="h-[62px] rounded-[15px] border border-border bg-bg font-mono text-[26px] font-bold text-ink transition-transform hover:bg-surface-2 active:translate-y-px active:scale-[0.97]"
                >
                  {key}
                </button>
              ),
            )}
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          <form className="flex items-end gap-2" onSubmit={submitPhone}>
            <div className="min-w-0 flex-1">
              <label htmlFor={phoneFieldId} className="mb-1.5 block text-sm font-medium text-ink">
                {t('pickupV3.phoneLabel')}
              </label>
              <div className="flex h-[58px] items-center gap-3 rounded-[14px] border border-border-strong bg-bg px-4">
                <Phone size={18} aria-hidden="true" className="shrink-0 text-muted" />
                <input
                  id={phoneFieldId}
                  inputMode="numeric"
                  placeholder={t('pickup.phonePlaceholder')}
                  value={phoneValue}
                  onChange={(event) => {
                    setJustConfirmed(false);
                    setPhoneFilter(null);
                    setPhoneValue(event.target.value.replace(/[^\d\s]/g, '').slice(0, 12));
                  }}
                  className="w-full bg-transparent font-mono text-xl text-ink outline-none placeholder:text-muted"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={phoneValue.replace(/\D/g, '').length < 4 || lookup.isFetching}
              className="h-[58px] rounded-[14px] bg-primary-strong px-5 text-sm font-bold text-on-primary transition-transform active:translate-y-px disabled:opacity-50"
            >
              {lookup.isFetching ? t('pickup.searching') : t('pickup.search')}
            </button>
          </form>

          {mode === 'phone' && phoneFilter && lookup.isSuccess ? (
            results.length === 0 ? (
              <p className="text-sm text-muted">{t('pickup.noMatch')}</p>
            ) : (
              <div className="space-y-2">
                {results.map((reservation) => (
                  <div
                    key={reservation.id}
                    className="flex items-center justify-between gap-3 rounded-[14px] border border-border bg-bg px-4 py-3"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="shrink-0 font-mono text-xl font-bold tracking-[0.14em] text-ink">
                        {reservation.code}
                      </span>
                      {/* Name + masked phone tell two same-suffix buyers apart (S9). */}
                      <span className="min-w-0">
                        <span className="block truncate text-[13.5px] font-semibold text-ink">
                          {reservation.buyerName}
                        </span>
                        {/* Kasa: the fallback flow also identifies the bag. */}
                        <span className="block truncate text-[12.5px] font-semibold text-ink">
                          {`${t(`bagCategory.${reservation.category}`)} · ${formatPrice(reservation.price, i18n.language)}`}
                        </span>
                        <span className="block font-mono text-[12px] text-muted tabular-nums">
                          {reservation.buyerPhoneMasked}
                        </span>
                      </span>
                    </span>
                    {reservation.status === 'RESERVED' ? (
                      <button
                        type="button"
                        data-testid="phone-confirm"
                        onClick={() => markCollected(reservation, 'PHONE_LOOKUP')}
                        disabled={confirm.isPending}
                        className="rounded-[11px] bg-success-soft px-4 py-2 text-sm font-bold text-success-ink outline outline-1 outline-success/40 transition-transform hover:brightness-[0.97] active:translate-y-px disabled:opacity-50"
                      >
                        {confirm.isPending ? t('pickup.confirming') : t('pickup.confirm')}
                      </button>
                    ) : (
                      <span
                        className={cn(
                          'rounded-full px-3 py-1 text-[13px] font-bold',
                          TONE_PILL[statusTone(reservation.status)],
                        )}
                      >
                        {t(`status.${reservation.status}`)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : null}

          <p className="rounded-[11px] bg-surface-2 px-3.5 py-2.5 text-[12.5px] text-muted">
            {t('pickupV3.phoneNote')}
          </p>
        </div>
      )}

      {justConfirmed ? (
        <p
          role="status"
          className="mt-4 rounded-md bg-success-soft px-3 py-2 text-sm font-medium text-success-ink"
        >
          {t('pickup.confirmed')}
        </p>
      ) : null}
      {confirm.isError ? (
        <p role="alert" className="mt-4 text-sm text-danger-ink">
          {t(errorMessageKey(confirm.error))}
        </p>
      ) : null}
      {lookup.isError ? (
        <p role="alert" className="mt-4 text-sm text-danger-ink">
          {t(errorMessageKey(lookup.error))}
        </p>
      ) : null}
    </div>
  );
}
