import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  auditEvents,
  chains,
  userVenues,
  users,
  venueNotes,
  venueNoteVenues,
  venues,
} from '@so/db/schema';
import {
  belgradeDateISO,
  belgradeWindowToUtc,
  type StaffRole,
} from '@so/domain';
import argon2 from 'argon2';
import request from 'supertest';
import { and, eq } from 'drizzle-orm';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';
import { MockStorageProvider } from './../src/infra/storage/providers/mock-storage.provider';
import { STORAGE_PROVIDER } from './../src/infra/storage/storage.types';

// Venue notes ("Napomene", spec 2026-07-07). Day-bound, owner-authored messages
// left on the Danas console: owners (chain/venue) write, staff only read. One
// note row targets many venues (join table); the chain owner is top authority
// (may delete any note in the chain, but only the author rewrites it).

/** Calendar-day arithmetic on an ISO date string — never ±24h wall-time math. */
function shiftDay(dayISO: string, delta: number): string {
  const shifted = new Date(`${dayISO}T12:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + delta);
  return shifted.toISOString().slice(0, 10);
}

let TODAY: string;
let TOMORROW: string;
let YESTERDAY: string;

interface NoteItem {
  id: string;
  body: string;
  noteDate: string;
  venues: Array<{ id: string; name: string }>;
  author: { id: string; name: string; role: string };
  canEdit: boolean;
  canDelete: boolean;
  createdAt: string;
}

interface NotePage {
  items: NoteItem[];
  total: number;
}

describe.skipIf(!process.env.RUN_DB_TESTS)('Venue notes (e2e, DB)', () => {
  let app: NestExpressApplication;
  let db: DbClient;
  let storage: MockStorageProvider;

  beforeAll(async () => {
    storage = new MockStorageProvider(900);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(STORAGE_PROVIDER)
      .useValue(storage)
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: async () => ({
          totalHits: 0,
          timeToExpire: 0,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .compile();
    db = moduleRef.get<DbClient>(DB_CLIENT);
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bufferLogs: true,
    });
    configureApp(app, validateEnv(process.env));
    await app.init();
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    await truncateTestTables(db, [
      'chains',
      'venues',
      'users',
      'user_venues',
      'audit_events',
      'buyers',
      'daily_offers',
      'reservations',
      'reservation_events',
      'billing_items',
      'strikes',
      'venue_notes',
      'venue_note_venues',
    ]);
    TODAY = belgradeDateISO(new Date());
    TOMORROW = shiftDay(TODAY, 1);
    YESTERDAY = shiftDay(TODAY, -1);
  });

  let seq = 0;
  async function seedChain(name: string) {
    const pib = `97${String(seq++).padStart(6, '0')}`;
    const [chain] = await db
      .insert(chains)
      .values({ name, pib, registrationNumber: pib })
      .returning();
    if (!chain) throw new Error('chain');
    return chain;
  }

  async function seedVenue(chainId: string, name: string) {
    const pib = `98${String(seq++).padStart(6, '0')}`;
    const [venue] = await db
      .insert(venues)
      .values({
        chainId,
        name,
        type: 'BAKERY',
        address: 'A',
        lat: 44,
        lng: 20,
        pib,
      })
      .returning();
    if (!venue) throw new Error('venue');
    return venue;
  }

  async function seedUser(
    chainId: string | null,
    role: StaffRole,
    name: string,
    venueIds: string[] = [],
  ) {
    const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
    const [user] = await db
      .insert(users)
      .values({ chainId, email: `st${seq++}@x.test`, passwordHash, name, role })
      .returning();
    if (!user) throw new Error('user');
    if (venueIds.length > 0) {
      await db
        .insert(userVenues)
        .values(venueIds.map((venueId) => ({ userId: user.id, venueId })));
    }
    return user;
  }

  async function loginAgent(email: string) {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/auth/login').send({ email, password: 'pw' });
    return agent;
  }

  async function auditRows(
    action: 'NOTE_CREATE' | 'NOTE_UPDATE' | 'NOTE_DELETE',
  ) {
    const rows = await db
      .select({ id: auditEvents.id, targetId: auditEvents.targetId })
      .from(auditEvents)
      .where(eq(auditEvents.action, action));
    return rows;
  }

  /** The standard fixture: one chain, two venues, four staff. */
  async function seedFixture() {
    const chain = await seedChain('Pekara Primer');
    const venueA = await seedVenue(chain.id, 'Vračar');
    const venueB = await seedVenue(chain.id, 'Zemun');
    const chainOwner = await seedUser(chain.id, 'CHAIN_OWNER', 'Milica', []);
    const venueOwnerA = await seedUser(chain.id, 'VENUE_OWNER', 'Petar', [
      venueA.id,
    ]);
    const staffA = await seedUser(chain.id, 'VENUE_STAFF', 'Ana', [venueA.id]);
    const staffB = await seedUser(chain.id, 'VENUE_STAFF', 'Boban', [
      venueB.id,
    ]);
    return { chain, venueA, venueB, chainOwner, venueOwnerA, staffA, staffB };
  }

  const venueNamesOf = (n: NoteItem | undefined) =>
    (n?.venues ?? []).map((v) => v.name).sort();
  const byBody = (notes: NoteItem[], body: string) =>
    notes.find((n) => n.body === body);

  describe('create + Danas strip', () => {
    it('chain owner posts to [A,B]; staff of A reads it today with canEdit/canDelete=false', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      const created = await owner.post('/venue-notes').send({
        body: 'Kifle od juče u kese — po 2.',
        noteDate: TODAY,
        venueIds: [f.venueA.id, f.venueB.id],
      });
      expect(created.status).toBe(201);
      const noteId = (created.body as NoteItem).id;

      const staff = await loginAgent(f.staffA.email);
      const res = await staff.get(`/venues/${f.venueA.id}/notes`);
      expect(res.status).toBe(200);
      const notes = res.body as NoteItem[];
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatchObject({
        body: 'Kifle od juče u kese — po 2.',
        noteDate: TODAY,
        canEdit: false,
        canDelete: false,
        author: { name: 'Milica', role: 'CHAIN_OWNER' },
      });
      expect(venueNamesOf(notes[0])).toEqual(['Vračar', 'Zemun']);

      const audit = await auditRows('NOTE_CREATE');
      expect(audit).toHaveLength(1);
      expect(audit[0]?.targetId).toBe(noteId);
    });

    it('a future-dated note is invisible today but visible via ?date=', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      await owner.post('/venue-notes').send({
        body: 'Sutrašnja napomena.',
        noteDate: TOMORROW,
        venueIds: [f.venueA.id],
      });

      const staff = await loginAgent(f.staffA.email);
      expect(
        ((await staff.get(`/venues/${f.venueA.id}/notes`)).body as NoteItem[])
          .length,
      ).toBe(0);
      expect(
        (
          (await staff.get(`/venues/${f.venueA.id}/notes?date=${TOMORROW}`))
            .body as NoteItem[]
        ).length,
      ).toBe(1);
    });

    it('author flags: own note is editable/deletable; chain owner may delete but not edit a foreign note', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      const venueOwner = await loginAgent(f.venueOwnerA.email);
      await owner.post('/venue-notes').send({
        body: 'Od lanca.',
        noteDate: TODAY,
        venueIds: [f.venueA.id],
      });
      await venueOwner.post('/venue-notes').send({
        body: 'Od lokala.',
        noteDate: TODAY,
        venueIds: [f.venueA.id],
      });

      const asVenueOwner = (
        await venueOwner.get(`/venues/${f.venueA.id}/notes`)
      ).body as NoteItem[];
      expect(byBody(asVenueOwner, 'Od lokala.')).toMatchObject({
        canEdit: true,
        canDelete: true,
      });
      expect(byBody(asVenueOwner, 'Od lanca.')).toMatchObject({
        canEdit: false,
        canDelete: false,
      });

      const asChainOwner = (await owner.get(`/venues/${f.venueA.id}/notes`))
        .body as NoteItem[];
      // The venue owner's note: the chain owner can delete (top authority) but
      // not rewrite (only the author edits).
      expect(byBody(asChainOwner, 'Od lokala.')).toMatchObject({
        canEdit: false,
        canDelete: true,
      });
    });
  });

  describe('validation', () => {
    it('past date → 400 NOTE_DATE_IN_PAST; blank/oversized body and empty venueIds → 400', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);

      const past = await owner.post('/venue-notes').send({
        body: 'Prošlost.',
        noteDate: YESTERDAY,
        venueIds: [f.venueA.id],
      });
      expect(past.status).toBe(400);
      expect(past.body.code).toBe('NOTE_DATE_IN_PAST');

      expect(
        (
          await owner.post('/venue-notes').send({
            body: '   ',
            noteDate: TODAY,
            venueIds: [f.venueA.id],
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await owner.post('/venue-notes').send({
            body: 'x'.repeat(501),
            noteDate: TODAY,
            venueIds: [f.venueA.id],
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await owner.post('/venue-notes').send({
            body: 'Bez lokala.',
            noteDate: TODAY,
            venueIds: [],
          })
        ).status,
      ).toBe(400);
    });
  });

  describe('update + delete', () => {
    async function createNote(
      agent: ReturnType<typeof request.agent>,
      body: string,
      venueIds: string[],
      noteDate = TODAY,
    ) {
      const res = await agent
        .post('/venue-notes')
        .send({ body, noteDate, venueIds });
      expect(res.status).toBe(201);
      return (res.body as NoteItem).id;
    }

    it('author cannot MOVE a note to a past date → 400 NOTE_DATE_IN_PAST', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      const id = await createNote(owner, 'Danas.', [f.venueA.id]);
      const res = await owner
        .patch(`/venue-notes/${id}`)
        .send({ noteDate: YESTERDAY });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('NOTE_DATE_IN_PAST');
    });

    it('author edits body and retargets [A] → [A,B]', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      const id = await createNote(owner, 'V1.', [f.venueA.id]);
      const res = await owner
        .patch(`/venue-notes/${id}`)
        .send({ body: 'V2.', venueIds: [f.venueA.id, f.venueB.id] });
      expect(res.status).toBe(200);
      const note = res.body as NoteItem;
      expect(note.body).toBe('V2.');
      expect(note.venues).toHaveLength(2);
      expect(await auditRows('NOTE_UPDATE')).toHaveLength(1);
    });

    it('author deletes own note; second delete → 404', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      const id = await createNote(owner, 'Za brisanje.', [f.venueA.id]);
      expect((await owner.delete(`/venue-notes/${id}`)).status).toBe(204);
      expect(
        ((await owner.get(`/venues/${f.venueA.id}/notes`)).body as NoteItem[])
          .length,
      ).toBe(0);
      expect(await auditRows('NOTE_DELETE')).toHaveLength(1);
      expect((await owner.delete(`/venue-notes/${id}`)).status).toBe(404);
    });

    it("chain owner deletes a venue owner's note in own chain → 204", async () => {
      const f = await seedFixture();
      const venueOwner = await loginAgent(f.venueOwnerA.email);
      const id = await createNote(venueOwner, 'Lokalna.', [f.venueA.id]);
      const owner = await loginAgent(f.chainOwner.email);
      expect((await owner.delete(`/venue-notes/${id}`)).status).toBe(204);
    });

    it('retarget shrink soft-deletes the link (not hard-delete) and re-add crosses the partial unique index', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      const id = await createNote(owner, 'Dve lokacije.', [
        f.venueA.id,
        f.venueB.id,
      ]);

      const shrink = await owner
        .patch(`/venue-notes/${id}`)
        .send({ venueIds: [f.venueA.id] });
      expect(shrink.status).toBe(200);
      expect((shrink.body as NoteItem).venues).toHaveLength(1);

      const staffB = await loginAgent(f.staffB.email);
      const afterShrink = (await staffB.get(`/venues/${f.venueB.id}/notes`))
        .body as NoteItem[];
      expect(afterShrink).toHaveLength(0);

      const link = await db
        .select()
        .from(venueNoteVenues)
        .where(
          and(
            eq(venueNoteVenues.noteId, id),
            eq(venueNoteVenues.venueId, f.venueB.id),
          ),
        );
      expect(link).toHaveLength(1);
      expect(link[0]?.deletedAt).not.toBeNull();

      const readd = await owner
        .patch(`/venue-notes/${id}`)
        .send({ venueIds: [f.venueA.id, f.venueB.id] });
      expect(readd.status).toBe(200);
      expect((readd.body as NoteItem).venues).toHaveLength(2);

      const afterReadd = (await staffB.get(`/venues/${f.venueB.id}/notes`))
        .body as NoteItem[];
      expect(afterReadd).toHaveLength(1);
    });

    it('a note that slips into the past (noteDate moved by the DB, not the API) reports canEdit=false, canDelete=true', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      // The API forbids creating/moving a note to a past date, so simulate the
      // day rolling over underneath an existing TODAY note directly in the DB.
      const id = await createNote(owner, 'Juče je bilo danas.', [f.venueA.id]);
      await db
        .update(venueNotes)
        .set({ noteDate: YESTERDAY })
        .where(eq(venueNotes.id, id));

      const list = ((await owner.get('/venue-notes')).body as NotePage).items;
      expect(byBody(list, 'Juče je bilo danas.')).toMatchObject({
        noteDate: YESTERDAY,
        canEdit: false,
        canDelete: true,
      });
    });
  });

  describe('IDOR / authz', () => {
    it('staff cannot post or list management notes → 403', async () => {
      const f = await seedFixture();
      const staff = await loginAgent(f.staffA.email);
      expect(
        (
          await staff.post('/venue-notes').send({
            body: 'Ne sme.',
            noteDate: TODAY,
            venueIds: [f.venueA.id],
          })
        ).status,
      ).toBe(403);
      expect((await staff.get('/venue-notes')).status).toBe(403);
    });

    it('staff cannot PATCH or DELETE a note, even one targeting their own venue → 403', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      const created = await owner.post('/venue-notes').send({
        body: 'Za osoblje A.',
        noteDate: TODAY,
        venueIds: [f.venueA.id],
      });
      const id = (created.body as NoteItem).id;

      const staffA = await loginAgent(f.staffA.email);
      const patched = await staffA
        .patch(`/venue-notes/${id}`)
        .send({ body: 'Pokušaj izmene.' });
      expect(patched.status).toBe(403);
      expect((await staffA.delete(`/venue-notes/${id}`)).status).toBe(403);
    });

    it('staff of B cannot read the Danas strip of venue A → 404', async () => {
      const f = await seedFixture();
      const staffB = await loginAgent(f.staffB.email);
      expect((await staffB.get(`/venues/${f.venueA.id}/notes`)).status).toBe(
        404,
      );
    });

    it('venue owner A posting to venue B (not theirs) → 404', async () => {
      const f = await seedFixture();
      const venueOwner = await loginAgent(f.venueOwnerA.email);
      const res = await venueOwner.post('/venue-notes').send({
        body: 'Tuđi lokal.',
        noteDate: TODAY,
        venueIds: [f.venueB.id],
      });
      expect(res.status).toBe(404);
    });

    it("venue owner A cannot edit or delete the chain owner's note → 403 NOTE_FORBIDDEN", async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      const created = await owner.post('/venue-notes').send({
        body: 'Od lanca.',
        noteDate: TODAY,
        venueIds: [f.venueA.id],
      });
      const id = (created.body as NoteItem).id;

      const venueOwner = await loginAgent(f.venueOwnerA.email);
      const patched = await venueOwner
        .patch(`/venue-notes/${id}`)
        .send({ body: 'Kradem.' });
      expect(patched.status).toBe(403);
      expect(patched.body.code).toBe('NOTE_FORBIDDEN');
      expect((await venueOwner.delete(`/venue-notes/${id}`)).status).toBe(403);
    });

    it('a foreign chain owner sees nothing of our chain → 404 on read/edit/delete', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      const created = await owner.post('/venue-notes').send({
        body: 'Naša napomena.',
        noteDate: TODAY,
        venueIds: [f.venueA.id],
      });
      const id = (created.body as NoteItem).id;

      const otherChain = await seedChain('Kifla');
      const foreignOwner = await seedUser(
        otherChain.id,
        'CHAIN_OWNER',
        'Tuđin',
        [],
      );
      const foreign = await loginAgent(foreignOwner.email);
      expect((await foreign.get(`/venues/${f.venueA.id}/notes`)).status).toBe(
        404,
      );
      expect(
        (await foreign.patch(`/venue-notes/${id}`).send({ body: 'Otimam.' }))
          .status,
      ).toBe(404);
      expect((await foreign.delete(`/venue-notes/${id}`)).status).toBe(404);
    });
  });

  describe('management list (GET /venue-notes)', () => {
    it('scopes the list to the actor: chain owner sees both, venue owner A sees only A', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      await owner.post('/venue-notes').send({
        body: 'Danas A.',
        noteDate: TODAY,
        venueIds: [f.venueA.id],
      });
      await owner.post('/venue-notes').send({
        body: 'Sutra B.',
        noteDate: TOMORROW,
        venueIds: [f.venueB.id],
      });

      const asChainOwner = (await owner.get(`/venue-notes?from=${TODAY}`))
        .body as NotePage;
      expect(asChainOwner.items).toHaveLength(2);
      expect(asChainOwner.total).toBe(2);

      const venueOwner = await loginAgent(f.venueOwnerA.email);
      const asVenueOwner = (await venueOwner.get(`/venue-notes?from=${TODAY}`))
        .body as NotePage;
      expect(asVenueOwner.items).toHaveLength(1);
      expect(asVenueOwner.total).toBe(1);
      expect(asVenueOwner.items[0]?.body).toBe('Danas A.');
    });
  });

  describe('report query (server-side filter/sort/paginate)', () => {
    async function post(
      agent: ReturnType<typeof request.agent>,
      body: string,
      venueIds: string[],
      noteDate = TODAY,
    ) {
      const res = await agent
        .post('/venue-notes')
        .send({ body, noteDate, venueIds });
      expect(res.status).toBe(201);
      return (res.body as NoteItem).id;
    }
    const pageOf = (body: unknown) => body as NotePage;

    it('filters by noteDate range (?from)', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      await post(owner, 'Danas.', [f.venueA.id], TODAY);
      await post(owner, 'Sutra.', [f.venueA.id], TOMORROW);

      const page = pageOf(
        (await owner.get(`/venue-notes?from=${TOMORROW}`)).body,
      );
      expect(page.total).toBe(1);
      expect(page.items).toHaveLength(1);
      expect(page.items[0]?.body).toBe('Sutra.');
    });

    it('filters by createdAt Belgrade-day range', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      const id = await post(owner, 'Kreirano juče.', [f.venueA.id], TODAY);
      // Roll the creation instant back to yesterday (Belgrade) directly in the DB.
      await db
        .update(venueNotes)
        .set({ createdAt: new Date(`${YESTERDAY}T12:00:00Z`) })
        .where(eq(venueNotes.id, id));

      const excluded = pageOf(
        (await owner.get(`/venue-notes?createdFrom=${TODAY}`)).body,
      );
      expect(excluded.total).toBe(0);
      expect(excluded.items).toHaveLength(0);

      const included = pageOf(
        (await owner.get(`/venue-notes?createdTo=${YESTERDAY}`)).body,
      );
      expect(included.total).toBe(1);
      expect(included.items[0]?.body).toBe('Kreirano juče.');
    });

    it('buckets createdAt by Belgrade day at the local-midnight edge', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      const id = await post(owner, 'Preko ponoći.', [f.venueA.id], TODAY);
      // 00:30 Belgrade time TODAY is still YESTERDAY's UTC date — 23:30Z in
      // winter (CET), 22:30Z in summer (CEST). Derived rather than hardcoded
      // so the edge holds in both seasons.
      const justAfterMidnight = belgradeWindowToUtc(TODAY, '00:30');
      expect(justAfterMidnight.toISOString().slice(0, 10)).toBe(YESTERDAY);
      await db
        .update(venueNotes)
        .set({ createdAt: justAfterMidnight })
        .where(eq(venueNotes.id, id));

      // createdTo=YESTERDAY is exclusive of the next Belgrade day, so the note
      // (which is already TODAY in Belgrade) must be EXCLUDED.
      const excluded = pageOf(
        (await owner.get(`/venue-notes?createdTo=${YESTERDAY}`)).body,
      );
      expect(excluded.total).toBe(0);
      expect(excluded.items).toHaveLength(0);

      // createdFrom=TODAY starts at the Belgrade day boundary, so the same note
      // must be INCLUDED.
      const included = pageOf(
        (await owner.get(`/venue-notes?createdFrom=${TODAY}`)).body,
      );
      expect(included.total).toBe(1);
      expect(included.items[0]?.body).toBe('Preko ponoći.');
    });

    it('searches body and author name (case-insensitive)', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email); // Milica
      const venueOwner = await loginAgent(f.venueOwnerA.email); // Petar
      await post(owner, 'Kifle u kese.', [f.venueA.id]);
      await post(venueOwner, 'Burek za osoblje.', [f.venueA.id]);

      const byBodyRes = pageOf(
        (await owner.get('/venue-notes?search=BUREK')).body,
      );
      expect(byBodyRes.total).toBe(1);
      expect(byBodyRes.items[0]?.body).toBe('Burek za osoblje.');

      const byAuthor = pageOf(
        (await owner.get('/venue-notes?search=milica')).body,
      );
      expect(byAuthor.total).toBe(1);
      expect(byAuthor.items[0]?.author.name).toBe('Milica');
    });

    it('sorts by author name asc', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email); // Milica
      const venueOwner = await loginAgent(f.venueOwnerA.email); // Petar
      await post(venueOwner, 'Od Petra.', [f.venueA.id]);
      await post(owner, 'Od Milice.', [f.venueA.id]);

      const page = pageOf(
        (await owner.get('/venue-notes?sort=author&dir=asc')).body,
      );
      expect(page.items.map((n) => n.author.name)).toEqual(['Milica', 'Petar']);
    });

    it('flips noteDate order with dir', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      await post(owner, 'Danas.', [f.venueA.id], TODAY);
      await post(owner, 'Sutra.', [f.venueA.id], TOMORROW);

      const asc = pageOf(
        (await owner.get('/venue-notes?sort=noteDate&dir=asc')).body,
      );
      expect(asc.items.map((n) => n.body)).toEqual(['Danas.', 'Sutra.']);
      const desc = pageOf(
        (await owner.get('/venue-notes?sort=noteDate&dir=desc')).body,
      );
      expect(desc.items.map((n) => n.body)).toEqual(['Sutra.', 'Danas.']);
    });

    it('sorts by createdAt', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      const oldId = await post(owner, 'Starije.', [f.venueA.id], TODAY);
      await post(owner, 'Novije.', [f.venueA.id], TODAY);
      await db
        .update(venueNotes)
        .set({ createdAt: new Date(`${YESTERDAY}T12:00:00Z`) })
        .where(eq(venueNotes.id, oldId));

      const asc = pageOf(
        (await owner.get('/venue-notes?sort=createdAt&dir=asc')).body,
      );
      expect(asc.items.map((n) => n.body)).toEqual(['Starije.', 'Novije.']);
    });

    it('paginates: 15 notes → page 1 has 12, page 2 has 3, total 15', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      for (let i = 0; i < 15; i++) {
        await post(owner, `Napomena ${i}.`, [f.venueA.id], TODAY);
      }

      const page1 = pageOf(
        (await owner.get('/venue-notes?pageSize=12&page=1')).body,
      );
      expect(page1.total).toBe(15);
      expect(page1.items).toHaveLength(12);

      const page2 = pageOf(
        (await owner.get('/venue-notes?pageSize=12&page=2')).body,
      );
      expect(page2.total).toBe(15);
      expect(page2.items).toHaveLength(3);
    });

    it('the max page (pageSize=100) returns every today note in one shot — the management dialog path', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      for (let i = 0; i < 15; i++) {
        await post(owner, `Napomena ${i}.`, [f.venueA.id], TODAY);
      }

      const page = pageOf(
        (await owner.get(`/venue-notes?from=${TODAY}&pageSize=100`)).body,
      );
      expect(page.total).toBe(15);
      expect(page.items).toHaveLength(15);
    });

    it('a page past the end is empty but still reports the full total', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      for (let i = 0; i < 15; i++) {
        await post(owner, `Napomena ${i}.`, [f.venueA.id], TODAY);
      }

      const page3 = pageOf(
        (await owner.get('/venue-notes?pageSize=12&page=3')).body,
      );
      expect(page3.total).toBe(15);
      expect(page3.items).toHaveLength(0);
    });

    it('canEdit honors the date rule in envelope items', async () => {
      const f = await seedFixture();
      const owner = await loginAgent(f.chainOwner.email);
      const id = await post(owner, 'Sklizne u prošlost.', [f.venueA.id], TODAY);
      await db
        .update(venueNotes)
        .set({ noteDate: YESTERDAY })
        .where(eq(venueNotes.id, id));

      const page = pageOf((await owner.get('/venue-notes')).body);
      expect(byBody(page.items, 'Sklizne u prošlost.')).toMatchObject({
        canEdit: false,
        canDelete: true,
      });
    });
  });
});
