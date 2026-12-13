import {
  selfProfileUpdateRequestSchema,
  staffListItemSchema,
  staffMeResponseSchema,
  staffUpdateRequestSchema,
  userCreateRequestSchema,
  userResponseSchema,
} from './user';

const validUser = {
  email: 'staff@chain.test',
  name: 'Ana Anić',
  role: 'VENUE_STAFF' as const,
  password: 'Str0ngP@ssword',
};

describe('userCreateRequestSchema — password field', () => {
  it('parses a valid user create request with password', () => {
    expect(userCreateRequestSchema.safeParse(validUser).success).toBe(true);
  });

  it('rejects a password shorter than 10 chars', () => {
    expect(userCreateRequestSchema.safeParse({ ...validUser, password: 'short' }).success).toBe(
      false,
    );
  });

  it('rejects a password longer than 200 chars', () => {
    expect(
      userCreateRequestSchema.safeParse({ ...validUser, password: 'a'.repeat(201) }).success,
    ).toBe(false);
  });

  it('rejects a missing password', () => {
    const { password: _omit, ...rest } = validUser;
    void _omit;
    expect(userCreateRequestSchema.safeParse(rest).success).toBe(false);
  });
});

describe('userResponseSchema', () => {
  it('strips passwordHash from parsed output', () => {
    const row = {
      id: '018f9a1e-0000-7000-8000-000000000001',
      email: 'staff@chain.test',
      name: 'Ana Anić',
      role: 'VENUE_STAFF' as const,
      chainId: '018f9a1e-0000-7000-8000-000000000002',
      passwordHash: 'super-secret-hash',
      avatarKey: null,
      passwordSetAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };
    const parsed = userResponseSchema.parse(row) as Record<string, unknown>;
    expect('passwordHash' in parsed).toBe(false);
  });

  // A whitelist, not a blacklist: a column added to `users` later (an MFA
  // secret, a lockout counter) must never reach a response by default.
  it('exposes exactly the whitelisted fields', () => {
    expect(Object.keys(userResponseSchema.shape).sort()).toEqual([
      'chainId',
      'createdAt',
      'email',
      'id',
      'name',
      'passwordSetAt',
      'role',
    ]);
  });
});

describe('staffMeResponseSchema', () => {
  const me = {
    id: '018f9a1e-0000-7000-8000-000000000001',
    email: 'staff@chain.test',
    name: 'Ana Anić',
    role: 'VENUE_STAFF' as const,
    chainId: '018f9a1e-0000-7000-8000-000000000002',
    chainName: 'Pekara Primer',
    avatarUrl: null,
    venues: [{ id: '018f9a1e-0000-7000-8000-000000000010', name: 'Pekara Centar' }],
  };

  it('accepts the whitelisted who-am-I shape (chain fields null for ADMIN)', () => {
    expect(staffMeResponseSchema.safeParse(me).success).toBe(true);
    expect(
      staffMeResponseSchema.safeParse({ ...me, role: 'ADMIN', chainId: null, chainName: null })
        .success,
    ).toBe(true);
  });

  it('requires chainName (the manager header shows it)', () => {
    const { chainName: _omitted, ...withoutChainName } = me;
    expect(staffMeResponseSchema.safeParse(withoutChainName).success).toBe(false);
  });

  it('strips passwordHash and timestamps by construction', () => {
    const parsed = staffMeResponseSchema.parse({
      ...me,
      passwordHash: 'super-secret-hash',
      createdAt: new Date(),
      deletedAt: null,
    }) as Record<string, unknown>;
    expect('passwordHash' in parsed).toBe(false);
    expect('createdAt' in parsed).toBe(false);
  });

  it('rejects BUYER — this is a staff-only shape', () => {
    expect(staffMeResponseSchema.safeParse({ ...me, role: 'BUYER' }).success).toBe(false);
  });
});

describe('staffListItemSchema', () => {
  const item = {
    id: '018f9a1e-0000-7000-8000-000000000001',
    name: 'Ana Anić',
    email: 'staff@chain.test',
    role: 'VENUE_STAFF' as const,
    venues: [{ id: '018f9a1e-0000-7000-8000-000000000010', name: 'Pekara Centar' }],
    avatarUrl: null,
    manageable: true,
  };

  it('accepts a staff row with venue assignments', () => {
    expect(staffListItemSchema.safeParse(item).success).toBe(true);
  });

  it('requires the server-decided manageable flag', () => {
    const { manageable: _omitted, ...withoutFlag } = item;
    expect(staffListItemSchema.safeParse(withoutFlag).success).toBe(false);
  });

  it('accepts an empty venues list (offboarded / chain-level account)', () => {
    expect(staffListItemSchema.safeParse({ ...item, venues: [] }).success).toBe(true);
  });

  it('strips passwordHash and timestamps by construction', () => {
    const parsed = staffListItemSchema.parse({
      ...item,
      passwordHash: 'super-secret-hash',
      createdAt: new Date(),
      deletedAt: null,
    }) as Record<string, unknown>;
    expect('passwordHash' in parsed).toBe(false);
    expect('createdAt' in parsed).toBe(false);
  });

  it('rejects BUYER — staff roles only', () => {
    expect(staffListItemSchema.safeParse({ ...item, role: 'BUYER' }).success).toBe(false);
  });

  it('rejects a venue entry without a name', () => {
    expect(
      staffListItemSchema.safeParse({
        ...item,
        venues: [{ id: '018f9a1e-0000-7000-8000-000000000010' }],
      }).success,
    ).toBe(false);
  });

  it('carries the avatar as a nullable presigned URL — required field, no key leaks', () => {
    expect(staffListItemSchema.safeParse({ ...item, avatarUrl: null }).success).toBe(true);
    expect(staffListItemSchema.safeParse({ ...item, avatarUrl: 'https://s/x.png' }).success).toBe(
      true,
    );
    const { avatarUrl: _omit, ...withoutAvatar } = item;
    void _omit;
    expect(staffListItemSchema.safeParse(withoutAvatar).success).toBe(false);
  });
});

describe('staffUpdateRequestSchema', () => {
  const venueId = '018f9a1e-0000-7000-8000-000000000010';

  it('accepts venueIds alone (assignment edit)', () => {
    expect(staffUpdateRequestSchema.safeParse({ venueIds: [venueId] }).success).toBe(true);
  });

  it('accepts name alone (typo fix)', () => {
    expect(staffUpdateRequestSchema.safeParse({ name: 'Ana Anić' }).success).toBe(true);
  });

  it('accepts both fields together', () => {
    expect(
      staffUpdateRequestSchema.safeParse({ name: 'Ana Anić', venueIds: [venueId] }).success,
    ).toBe(true);
  });

  it('rejects an empty object — the request must change something', () => {
    expect(staffUpdateRequestSchema.safeParse({}).success).toBe(false);
  });

  it('rejects an empty venue list — removing all access is the offboard endpoint, not PATCH', () => {
    expect(staffUpdateRequestSchema.safeParse({ venueIds: [] }).success).toBe(false);
  });

  it('rejects non-uuid venue entries', () => {
    expect(staffUpdateRequestSchema.safeParse({ venueIds: ['venue-10'] }).success).toBe(false);
  });

  it('rejects a blank or overlong name', () => {
    expect(staffUpdateRequestSchema.safeParse({ name: '' }).success).toBe(false);
    expect(staffUpdateRequestSchema.safeParse({ name: 'a'.repeat(121) }).success).toBe(false);
  });

  it('accepts an avatar change alone: a storage key to set, null to clear', () => {
    expect(staffUpdateRequestSchema.safeParse({ avatarKey: 'avatars/u1/x.png' }).success).toBe(
      true,
    );
    expect(staffUpdateRequestSchema.safeParse({ avatarKey: null }).success).toBe(true);
    expect(staffUpdateRequestSchema.safeParse({ avatarKey: '' }).success).toBe(false);
  });
});

describe('selfProfileUpdateRequestSchema', () => {
  const venueId = '018f9a1e-0000-7000-8000-000000000010';

  it('accepts name alone and avatarKey alone (set or clear)', () => {
    expect(selfProfileUpdateRequestSchema.safeParse({ name: 'Ana Anić' }).success).toBe(true);
    expect(
      selfProfileUpdateRequestSchema.safeParse({ avatarKey: 'avatars/u1/x.png' }).success,
    ).toBe(true);
    expect(selfProfileUpdateRequestSchema.safeParse({ avatarKey: null }).success).toBe(true);
  });

  it('rejects an empty object — the request must change something', () => {
    expect(selfProfileUpdateRequestSchema.safeParse({}).success).toBe(false);
  });

  it('does NOT accept venueIds — a self grant is not expressible (no self-escalation)', () => {
    // venueIds is not a field: strict? no, but the refine still needs name|avatarKey,
    // and the extra key is stripped — so a venueIds-only body has no valid field → fails.
    expect(selfProfileUpdateRequestSchema.safeParse({ venueIds: [venueId] }).success).toBe(false);
    const parsed = selfProfileUpdateRequestSchema.parse({
      name: 'Ana',
      venueIds: [venueId],
    }) as Record<string, unknown>;
    expect('venueIds' in parsed).toBe(false);
  });

  it('rejects a blank or overlong name', () => {
    expect(selfProfileUpdateRequestSchema.safeParse({ name: '' }).success).toBe(false);
    expect(selfProfileUpdateRequestSchema.safeParse({ name: 'a'.repeat(121) }).success).toBe(false);
  });
});
