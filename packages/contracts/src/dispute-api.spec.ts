import { disputeOpenRequestSchema, buyerDisputeResponseSchema } from './dispute';
import { uploadUrlRequestSchema } from './upload';

describe('uploadUrlRequestSchema', () => {
  it('requires contentType + ext', () => {
    expect(uploadUrlRequestSchema.safeParse({ contentType: 'image/png', ext: 'png' }).success).toBe(
      true,
    );
    expect(uploadUrlRequestSchema.safeParse({ contentType: 'image/png' }).success).toBe(false);
  });
});

describe('disputeOpenRequestSchema', () => {
  it('all fields optional; swipe range-checked', () => {
    expect(disputeOpenRequestSchema.safeParse({}).success).toBe(true);
    expect(disputeOpenRequestSchema.safeParse({ swipe: { lat: 44, lng: 20 } }).success).toBe(true);
    expect(disputeOpenRequestSchema.safeParse({ swipe: { lat: 999, lng: 20 } }).success).toBe(
      false,
    );
    expect(
      disputeOpenRequestSchema.safeParse({ receiptPhotoKey: 'disputes/abc.png' }).success,
    ).toBe(true);
  });

  it('accepts the buyer description (free-text "what happened"), caps its length', () => {
    expect(
      disputeOpenRequestSchema.safeParse({
        receiptPhotoKey: 'disputes/abc.png',
        description: 'Kesa je bila skoro prazna.',
      }).success,
    ).toBe(true);
    expect(disputeOpenRequestSchema.safeParse({ description: '' }).success).toBe(false);
    expect(disputeOpenRequestSchema.safeParse({ description: 'x'.repeat(1001) }).success).toBe(
      false,
    );
  });
});

describe('buyerDisputeResponseSchema', () => {
  const base = {
    id: '018f9a1e-0000-7000-8000-000000000001',
    reservationId: '018f9a1e-0000-7000-8000-000000000002',
    status: 'OPEN' as const,
    openedAt: new Date(),
    reservationStatus: 'NO_SHOW' as const,
    venueName: 'Pekara Ogled',
    reservationCode: '4471',
    receiptPhotoUrl: 'https://storage.example/receipt?sig=x',
    bagPhotoUrl: null,
    description: 'Kesa je bila skoro prazna.',
  };

  it('carries the buyer own description (nullable, required field)', () => {
    expect(buyerDisputeResponseSchema.parse(base).description).toBe('Kesa je bila skoro prazna.');
    expect(buyerDisputeResponseSchema.safeParse({ ...base, description: null }).success).toBe(true);
    const { description: _d, ...rest } = base;
    expect(buyerDisputeResponseSchema.safeParse(rest).success).toBe(false);
  });

  it('whitelists status + reservationStatus, excludes notes/resolvedBy', () => {
    const parsed = buyerDisputeResponseSchema.parse({
      ...base,
      notes: 'secret',
      resolvedBy: 'admin',
    });
    expect('notes' in parsed).toBe(false);
    expect('resolvedBy' in parsed).toBe(false);
    expect(parsed.reservationStatus).toBe('NO_SHOW');
  });

  it('carries the reservation context + presigned photo URLs (nullable)', () => {
    expect(buyerDisputeResponseSchema.safeParse(base).success).toBe(true);
    const {
      venueName: _v,
      reservationCode: _c,
      receiptPhotoUrl: _r,
      bagPhotoUrl: _b,
      ...rest
    } = base;
    expect(buyerDisputeResponseSchema.safeParse(rest).success).toBe(false);
  });
});
