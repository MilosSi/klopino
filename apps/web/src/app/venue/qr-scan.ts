/**
 * QR scan support helpers (progressive enhancement — the button exists
 * only where the NATIVE BarcodeDetector + camera exist; everything else keeps
 * the 4-digit keypad). No scanning library: venue tablets are Chrome/Android,
 * and where the API is missing the feature simply is not offered.
 */

/** The buyer QR encodes exactly the 4-digit pickup code — anything else is noise. */
export function extractPickupCode(raw: string): string | null {
  const text = raw.trim();
  return /^\d{4}$/.test(text) ? text : null;
}

// Minimal typing for the native API (not in lib.dom yet).
export interface DetectedBarcode {
  rawValue: string;
}
export interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

export function supportsQrScan(): boolean {
  return (
    typeof window !== 'undefined' &&
    'BarcodeDetector' in window &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

export function createQrDetector(): BarcodeDetectorLike {
  const ctor = (window as unknown as { BarcodeDetector: BarcodeDetectorCtor }).BarcodeDetector;
  return new ctor({ formats: ['qr_code'] });
}
