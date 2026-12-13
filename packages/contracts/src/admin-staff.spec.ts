import {
  adminStaffCreateRequestSchema,
  adminStaffItemSchema,
  adminStaffListQuerySchema,
  adminStaffListResponseSchema,
} from './admin-staff';

const item = {
  id: '018f9a1e-0000-7000-8000-000000000001',
  name: 'Milica Jović',
  email: 'milica.jovic@klopino.example',
  createdAt: new Date('2026-01-04T10:00:00Z'),
  invitePending: false,
  isSelf: true,
};

describe('adminStaffItemSchema — platform-admin row (staff list)', () => {
  it('accepts the whitelisted row', () => {
    expect(adminStaffItemSchema.safeParse(item).success).toBe(true);
  });

  it('requires invitePending and isSelf (the UI chips key off them)', () => {
    const { invitePending: _p, ...noPending } = item;
    expect(adminStaffItemSchema.safeParse(noPending).success).toBe(false);
    const { isSelf: _s, ...noSelf } = item;
    expect(adminStaffItemSchema.safeParse(noSelf).success).toBe(false);
  });

  it('strips passwordHash and raw passwordSetAt by construction (only the bool crosses)', () => {
    const parsed = adminStaffItemSchema.parse({
      ...item,
      passwordHash: 'super-secret-hash',
      passwordSetAt: new Date(),
      deletedAt: null,
    }) as Record<string, unknown>;
    expect('passwordHash' in parsed).toBe(false);
    expect('passwordSetAt' in parsed).toBe(false);
    expect('deletedAt' in parsed).toBe(false);
  });
});

describe('adminStaffListQuerySchema — q/invite/sort/pagination', () => {
  it('accepts an empty query with the browse defaults (name asc, page 1/12)', () => {
    const parsed = adminStaffListQuerySchema.parse({});
    expect(parsed.q).toBeUndefined();
    expect(parsed.invite).toBeUndefined();
    expect(parsed.sort).toBe('name');
    expect(parsed.desc).toBe(false);
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(12);
  });

  it('accepts invite/sort/desc filters and coerces page/pageSize from strings', () => {
    const parsed = adminStaffListQuerySchema.parse({
      q: 'sofija',
      invite: 'pending',
      sort: 'createdAt',
      desc: 'true',
      page: '2',
      pageSize: '20',
    });
    expect(parsed.q).toBe('sofija');
    expect(parsed.invite).toBe('pending');
    expect(parsed.sort).toBe('createdAt');
    expect(parsed.desc).toBe(true);
    expect(parsed.page).toBe(2);
    expect(parsed.pageSize).toBe(20);
  });

  it('rejects an unknown invite value or sort key', () => {
    expect(adminStaffListQuerySchema.safeParse({ invite: 'expired' }).success).toBe(false);
    expect(adminStaffListQuerySchema.safeParse({ sort: 'email' }).success).toBe(false);
  });

  it('caps pageSize at 50 and rejects a q over 200 chars', () => {
    expect(adminStaffListQuerySchema.safeParse({ pageSize: 51 }).success).toBe(false);
    expect(adminStaffListQuerySchema.safeParse({ q: 'x'.repeat(201) }).success).toBe(false);
  });
});

describe('adminStaffListResponseSchema — v2 envelope', () => {
  const envelope = {
    items: [item],
    total: 1,
    inviteCounts: { active: 1, pending: 0 },
    page: 1,
    pageSize: 12,
  };

  it('accepts the envelope and requires total', () => {
    expect(adminStaffListResponseSchema.safeParse(envelope).success).toBe(true);
    const { total: _t, ...noTotal } = envelope;
    expect(adminStaffListResponseSchema.safeParse(noTotal).success).toBe(false);
  });

  it('requires inviteCounts (the filter pills) and page/pageSize', () => {
    const { inviteCounts: _c, ...noCounts } = envelope;
    expect(adminStaffListResponseSchema.safeParse(noCounts).success).toBe(false);
    const { page: _p, ...noPage } = envelope;
    expect(adminStaffListResponseSchema.safeParse(noPage).success).toBe(false);
    const { pageSize: _s, ...noPageSize } = envelope;
    expect(adminStaffListResponseSchema.safeParse(noPageSize).success).toBe(false);
  });

  it('rejects non-integer inviteCounts', () => {
    expect(
      adminStaffListResponseSchema.safeParse({
        ...envelope,
        inviteCounts: { active: 0.5, pending: 0 },
      }).success,
    ).toBe(false);
  });

  it('accepts an empty page (defensive — the seeded caller is always a row, but the shape allows it)', () => {
    expect(
      adminStaffListResponseSchema.safeParse({
        ...envelope,
        items: [],
        total: 0,
        inviteCounts: { active: 0, pending: 0 },
      }).success,
    ).toBe(true);
  });
});

describe('adminStaffCreateRequestSchema — invite body {name, email}', () => {
  const valid = { name: 'Sofija Ristić', email: 'sofija.ristic@klopino.example' };

  it('accepts a valid invite body', () => {
    expect(adminStaffCreateRequestSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects a blank or overlong name', () => {
    expect(adminStaffCreateRequestSchema.safeParse({ ...valid, name: '' }).success).toBe(false);
    expect(
      adminStaffCreateRequestSchema.safeParse({ ...valid, name: 'a'.repeat(121) }).success,
    ).toBe(false);
  });

  it('rejects a malformed or overlong email', () => {
    expect(adminStaffCreateRequestSchema.safeParse({ ...valid, email: 'nope' }).success).toBe(
      false,
    );
    expect(
      adminStaffCreateRequestSchema.safeParse({ ...valid, email: `${'a'.repeat(160)}@x.test` })
        .success,
    ).toBe(false);
  });

  it('does NOT accept a password or role — the account is minted via the invite flow only', () => {
    const parsed = adminStaffCreateRequestSchema.parse({
      ...valid,
      password: 'sneaky-password',
      role: 'ADMIN',
    }) as Record<string, unknown>;
    expect('password' in parsed).toBe(false);
    expect('role' in parsed).toBe(false);
  });
});
