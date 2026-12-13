import { Test } from '@nestjs/testing';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import { chains, userVenues, users, venues } from '@so/db/schema';
import type { StaffRole } from '@so/domain';
import { and, eq } from 'drizzle-orm';

import { AppModule } from './../src/app.module';
import { DB_CLIENT } from './../src/db/db.module';
import { accessibleVenueIds, userCanAccessVenue } from './../src/staff/access';

function first<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (!row) throw new Error(`expected a ${what}`);
  return row;
}

let seq = 0;
const uniq = (): string => `${seq++}`.padStart(6, '0');

// Needs Postgres + migrations: runs under `pnpm test:db` (RUN_DB_TESTS=1, the CI db job).
describe.skipIf(!process.env.RUN_DB_TESTS)(
  'RBAC scope / worker mobility (e2e, DB)',
  () => {
    let db: DbClient;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      db = moduleRef.get<DbClient>(DB_CLIENT);
    });

    beforeEach(async () => {
      await truncateTestTables(db, [
        'chains',
        'venues',
        'users',
        'user_venues',
      ]);
    });

    async function seedChain(): Promise<string> {
      const c = first(
        await db
          .insert(chains)
          .values({ name: 'C', pib: uniq(), registrationNumber: uniq() })
          .returning(),
        'chain',
      );
      return c.id;
    }
    async function seedVenue(chainId: string): Promise<string> {
      const v = first(
        await db
          .insert(venues)
          .values({
            chainId,
            name: 'V',
            type: 'BAKERY',
            address: 'A',
            lat: 44,
            lng: 20,
            pib: uniq(),
          })
          .returning(),
        'venue',
      );
      return v.id;
    }
    async function seedUser(chainId: string, role: StaffRole): Promise<string> {
      const u = first(
        await db
          .insert(users)
          .values({
            chainId,
            email: `u${uniq()}@x.test`,
            passwordHash: 'x',
            name: 'N',
            role,
          })
          .returning(),
        'user',
      );
      return u.id;
    }

    it('CHAIN_OWNER reaches every venue in their chain, none of another', async () => {
      const chainA = await seedChain();
      const chainB = await seedChain();
      const a1 = await seedVenue(chainA);
      const a2 = await seedVenue(chainA);
      const b1 = await seedVenue(chainB);
      const owner = await seedUser(chainA, 'CHAIN_OWNER');

      expect((await accessibleVenueIds(db, owner)).sort()).toEqual(
        [a1, a2].sort(),
      );
      expect(
        await userCanAccessVenue(db, owner, { id: b1, chainId: chainB }),
      ).toBe(false);
    });

    it('a venue account reaches only its active assignments', async () => {
      const chainId = await seedChain();
      const v1 = await seedVenue(chainId);
      const v2 = await seedVenue(chainId);
      const staff = await seedUser(chainId, 'VENUE_STAFF');
      await db.insert(userVenues).values({ userId: staff, venueId: v1 });

      expect(await accessibleVenueIds(db, staff)).toEqual([v1]);
      expect(await userCanAccessVenue(db, staff, { id: v2, chainId })).toBe(
        false,
      );
    });

    it('worker mobility: deactivate in A, assign to B → only B, no A access', async () => {
      const chainId = await seedChain();
      const a = await seedVenue(chainId);
      const b = await seedVenue(chainId);
      const worker = await seedUser(chainId, 'VENUE_STAFF');
      await db.insert(userVenues).values({ userId: worker, venueId: a });

      // leaves A → deactivate the assignment (not the account)
      await db
        .update(userVenues)
        .set({ deletedAt: new Date() })
        .where(and(eq(userVenues.userId, worker), eq(userVenues.venueId, a)));
      // re-hired at B → new assignment on the same account
      await db.insert(userVenues).values({ userId: worker, venueId: b });

      expect(await accessibleVenueIds(db, worker)).toEqual([b]);
      expect(await userCanAccessVenue(db, worker, { id: a, chainId })).toBe(
        false,
      );
      expect(await userCanAccessVenue(db, worker, { id: b, chainId })).toBe(
        true,
      );
    });

    it('a soft-deleted venue drops out of a chain owner’s scope', async () => {
      const chainId = await seedChain();
      const live = await seedVenue(chainId);
      const gone = await seedVenue(chainId);
      const owner = await seedUser(chainId, 'CHAIN_OWNER');
      await db
        .update(venues)
        .set({ deletedAt: new Date() })
        .where(eq(venues.id, gone));

      expect(await accessibleVenueIds(db, owner)).toEqual([live]);
    });

    it('a soft-deleted account has no access', async () => {
      const chainId = await seedChain();
      await seedVenue(chainId);
      const owner = await seedUser(chainId, 'CHAIN_OWNER');
      await db
        .update(users)
        .set({ deletedAt: new Date() })
        .where(eq(users.id, owner));

      expect(await accessibleVenueIds(db, owner)).toEqual([]);
    });
  },
);
