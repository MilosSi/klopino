import { Camera } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../../ui/dialog';
import { createQrDetector, extractPickupCode, supportsQrScan } from './qr-scan';

/**
 * "Skeniraj QR" (O9/S1): opens the camera, decodes the buyer's QR and hands
 * the 4-digit code to the caller — which feeds the SAME lookup/confirm path
 * as manual entry (the staff still presses confirm). Rendered only where
 * the native BarcodeDetector + camera exist (progressive enhancement).
 */
export function QrScanButton({ onCode }: { onCode: (code: string) => void }) {
  const { t } = useTranslation('venue');
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timer: number | undefined;

    const stop = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (cancelled || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const detector = createQrDetector();
        const tick = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            const found = await detector.detect(videoRef.current);
            for (const barcode of found) {
              const code = extractPickupCode(barcode.rawValue);
              if (code) {
                stop();
                setOpen(false);
                onCode(code);
                return;
              }
            }
          } catch {
            // A single failed frame is noise — keep scanning.
          }
          timer = window.setTimeout(() => void tick(), 250);
        };
        void tick();
      } catch {
        // Permission denied / no camera — an honest message, keypad remains.
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      stop();
    };
  }, [open, onCode]);

  if (!supportsQrScan()) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setFailed(false);
          setOpen(true);
        }}
        className="flex items-center gap-2 rounded-[12px] border border-border bg-surface-2 px-3.5 py-2.5 text-sm font-bold text-ink transition-transform hover:bg-bg active:translate-y-px"
      >
        <Camera size={17} aria-hidden="true" />
        {t('pickupV3.scanCta')}
      </button>

      <Dialog open={open} onOpenChange={setOpen} title={t('pickupV3.scanTitle')}>
        <div className="mt-4 space-y-3">
          {failed ? (
            <p role="alert" className="text-sm text-danger-ink">
              {t('pickupV3.scanFailed')}
            </p>
          ) : (
            <>
              {/* Live camera preview (no audio track — captions inapplicable). */}
              <video
                ref={videoRef}
                playsInline
                muted
                className="aspect-square w-full rounded-[16px] bg-black object-cover"
              />
              <p className="text-[12.5px] text-muted">{t('pickupV3.scanHint')}</p>
            </>
          )}
        </div>
      </Dialog>
    </>
  );
}
