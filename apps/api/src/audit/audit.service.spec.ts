import { AuditService } from './audit.service';

describe('AuditService', () => {
  let service: AuditService;

  beforeEach(() => {
    service = new AuditService();
  });

  it('inserts the correct fields when payload is provided', async () => {
    const insertedValues: unknown[] = [];

    const mockTx = {
      insert: () => ({
        values: (row: unknown) => {
          insertedValues.push(row);
          return Promise.resolve();
        },
      }),
    } as never;

    await service.record(mockTx, {
      actorUserId: 'actor-uuid',
      action: 'VENUE_SUSPEND',
      targetType: 'venue',
      targetId: 'venue-uuid',
      payload: { reason: 'test' },
    });

    expect(insertedValues).toHaveLength(1);
    expect(insertedValues[0]).toMatchObject({
      actorUserId: 'actor-uuid',
      action: 'VENUE_SUSPEND',
      targetType: 'venue',
      targetId: 'venue-uuid',
      payload: { reason: 'test' },
    });
  });

  it('defaults payload to null when omitted', async () => {
    const insertedValues: unknown[] = [];

    const mockTx = {
      insert: () => ({
        values: (row: unknown) => {
          insertedValues.push(row);
          return Promise.resolve();
        },
      }),
    } as never;

    await service.record(mockTx, {
      actorUserId: 'actor-uuid',
      action: 'BUYER_BAN',
      targetType: 'buyer',
      targetId: 'buyer-uuid',
    });

    expect(insertedValues).toHaveLength(1);
    expect(insertedValues[0]).toMatchObject({
      actorUserId: 'actor-uuid',
      action: 'BUYER_BAN',
      targetType: 'buyer',
      targetId: 'buyer-uuid',
      payload: null,
    });
  });
});
