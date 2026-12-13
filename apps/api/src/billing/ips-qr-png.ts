import QRCode from 'qrcode';

/**
 * Render an NBS IPS QR string to a PNG buffer LOCALLY — no runtime call to the
 * NBS validator, so an NBS outage can never block issuing an invoice. The QR is
 * reproducible from the frozen invoice string, exactly like the PDF.
 *
 * Error correction level M is the NBS recommendation and leaves ample capacity
 * for our ~130-byte UTF-8 payload; `qrcode` auto-selects the smallest version.
 */
export async function renderIpsQrPng(text: string): Promise<Buffer> {
  return QRCode.toBuffer(text, {
    errorCorrectionLevel: 'M',
    type: 'png',
    margin: 1,
    scale: 4,
  });
}

/** Same QR as a `data:image/png;base64,...` URL for embedding in a pdfmake doc. */
export async function renderIpsQrDataUrl(text: string): Promise<string> {
  const png = await renderIpsQrPng(text);
  return `data:image/png;base64,${png.toString('base64')}`;
}
