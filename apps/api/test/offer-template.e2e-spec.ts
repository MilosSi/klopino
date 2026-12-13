import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import {
  bagCategoryLimits,
  chains,
  offerTemplateLines,
  users,
  userVenues,
  venues,
} from '@so/db/schema';
import argon2 from 'argon2';
import request from 'supertest';
import { and, eq, isNull } from 'drizzle-orm';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

describe.skipIf(!process.env.RUN_DB_TESTS)('Offer templates (e2e, DB)', () => {
  let app: NestExpressApplication;
  let db: DbClient;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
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
    // offer_template_lines is FK-cascaded from offer_templates.
    await truncateTestTables(db, [
      'chains',
      'venues',
      'users',
      'user_venues',
      'offer_templates',
    ]);
    // The migration seeds the limits (authoritative); this upsert only
    // re-creates them if another suite TRUNCATEd them (same as seed.ts).
    await db
      .insert(bagCategoryLimits)
      .values([
        { category: 'STANDARD', minPrice: 200, maxPrice: 500 },
        { category: 'PREMIUM', minPrice: 501, maxPrice: 700 },
        { category: 'GURMAN', minPrice: 701, maxPrice: 1000 },
      ])
      .onConflictDoNothing();
  });

  let seq = 0;
  async function seedVenueWithOwner() {
    const pib = `96${String(seq++).padStart(6, '0')}`;
    const [chain] = await db
      .insert(chains)
      .values({ name: 'C', pib, registrationNumber: pib })
      .returning();
    if (!chain) throw new Error('chain');
    const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
    const [owner] = await db
      .insert(users)
      .values({
        chainId: chain.id,
        email: `o${seq}@x.test`,
        passwordHash,
        name: 'O',
        role: 'CHAIN_OWNER',
      })
      .returning();
    const [venue] = await db
      .insert(venues)
      .values({
        chainId: chain.id,
        name: 'V',
        type: 'BAKERY',
        address: 'A',
        lat: 44,
        lng: 20,
        pib,
      })
      .returning();
    if (!owner || !venue) throw new Error('seed');
    return { chain, owner, venue };
  }
  async function ownerAgent(email: string) {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/auth/login').send({ email, password: 'pw' });
    return agent;
  }

  const tpl = {
    daysOfWeek: [1, 2, 3],
    lines: [{ category: 'STANDARD', bagCount: 5, price: 400 }],
    windowStartLocal: '15:00',
    windowEndLocal: '17:00',
  };

  it('owner creates a venue override; second → 409; PATCH edits; DELETE soft-deletes; then create works again', async () => {
    const { owner, venue } = await seedVenueWithOwner();
    const agent = await ownerAgent(owner.email);
    const created = await agent
      .post(`/venues/${venue.id}/offer-templates`)
      .send(tpl);
    expect(created.status).toBe(201);
    const conflict = await agent
      .post(`/venues/${venue.id}/offer-templates`)
      .send(tpl);
    expect(conflict.status).toBe(409);
    // Stable, translatable code — never a raw message (CLAUDE.md errors rule).
    expect(conflict.body.code).toBe('OFFER_TEMPLATE_EXISTS');
    const patched = await agent
      .patch(`/offer-templates/${created.body.id}`)
      .send({ lines: [{ category: 'STANDARD', bagCount: 9, price: 400 }] });
    expect(patched.body.lines).toEqual([
      { category: 'STANDARD', bagCount: 9, price: 400 },
    ]);
    expect(
      (await agent.delete(`/offer-templates/${created.body.id}`)).status,
    ).toBe(204);
    expect(
      (await agent.post(`/venues/${venue.id}/offer-templates`).send(tpl))
        .status,
    ).toBe(201);
  });

  it('chain default create is CHAIN_OWNER-only; cross-chain → 404; lists override + default', async () => {
    const a = await seedVenueWithOwner();
    const b = await seedVenueWithOwner();
    const agentA = await ownerAgent(a.owner.email);
    expect(
      (await agentA.post(`/chains/${a.chain.id}/offer-templates`).send(tpl))
        .status,
    ).toBe(201);
    expect(
      (await agentA.post(`/chains/${b.chain.id}/offer-templates`).send(tpl))
        .status,
    ).toBe(404);
    await agentA.post(`/venues/${a.venue.id}/offer-templates`).send({
      ...tpl,
      lines: [{ category: 'STANDARD', bagCount: 3, price: 400 }],
    });
    const list = await agentA.get(`/venues/${a.venue.id}/offer-templates`);
    expect(list.body.length).toBe(2);
  });

  it('IDOR: owner A cannot create override on venue B (404); STAFF cannot manage templates (403)', async () => {
    const a = await seedVenueWithOwner();
    const b = await seedVenueWithOwner();
    const agentA = await ownerAgent(a.owner.email);
    expect(
      (await agentA.post(`/venues/${b.venue.id}/offer-templates`).send(tpl))
        .status,
    ).toBe(404);
    const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
    const [staff] = await db
      .insert(users)
      .values({
        chainId: a.chain.id,
        email: `ts${seq}@x.test`,
        passwordHash,
        name: 'S',
        role: 'VENUE_STAFF',
      })
      .returning();
    if (!staff) throw new Error('staff');
    await db
      .insert(userVenues)
      .values({ userId: staff.id, venueId: a.venue.id });
    const staffAgent = request.agent(app.getHttpServer());
    await staffAgent
      .post('/auth/login')
      .send({ email: staff.email, password: 'pw' });
    expect(
      (await staffAgent.post(`/venues/${a.venue.id}/offer-templates`).send(tpl))
        .status,
    ).toBe(403);
  });

  it('anti-escalation: VENUE_OWNER and cross-chain CHAIN_OWNER cannot PATCH/DELETE a chain default (404)', async () => {
    const a = await seedVenueWithOwner();
    const b = await seedVenueWithOwner();
    const ownerA = await ownerAgent(a.owner.email);
    const created = await ownerA
      .post(`/chains/${a.chain.id}/offer-templates`)
      .send(tpl);
    expect(created.status).toBe(201);
    const defaultId = created.body.id;

    // A VENUE_OWNER assigned to a venue in chain A must NOT touch the chain default.
    const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
    const [venueOwner] = await db
      .insert(users)
      .values({
        chainId: a.chain.id,
        email: `vo${seq}@x.test`,
        passwordHash,
        name: 'VO',
        role: 'VENUE_OWNER',
      })
      .returning();
    if (!venueOwner) throw new Error('venueOwner');
    await db
      .insert(userVenues)
      .values({ userId: venueOwner.id, venueId: a.venue.id });
    const voAgent = request.agent(app.getHttpServer());
    await voAgent
      .post('/auth/login')
      .send({ email: venueOwner.email, password: 'pw' });
    expect(
      (
        await voAgent
          .patch(`/offer-templates/${defaultId}`)
          .send({ lines: [{ category: 'STANDARD', bagCount: 9, price: 400 }] })
      ).status,
    ).toBe(404);
    expect((await voAgent.delete(`/offer-templates/${defaultId}`)).status).toBe(
      404,
    );

    // A CHAIN_OWNER of chain B must NOT touch chain A's default.
    const ownerB = await ownerAgent(b.owner.email);
    expect(
      (
        await ownerB
          .patch(`/offer-templates/${defaultId}`)
          .send({ lines: [{ category: 'STANDARD', bagCount: 9, price: 400 }] })
      ).status,
    ).toBe(404);
    expect((await ownerB.delete(`/offer-templates/${defaultId}`)).status).toBe(
      404,
    );

    // The chain default is untouched: owner A still sees its 5-bag line.
    const list = await ownerA.get(`/venues/${a.venue.id}/offer-templates`);
    expect(
      list.body.find((t: { id: string }) => t.id === defaultId)?.lines,
    ).toEqual([{ category: 'STANDARD', bagCount: 5, price: 400 }]);
  });

  it('400 on an inverted pickup window (end ≤ start), on create and paired PATCH', async () => {
    const { owner, venue } = await seedVenueWithOwner();
    const agent = await ownerAgent(owner.email);
    expect(
      (
        await agent
          .post(`/venues/${venue.id}/offer-templates`)
          .send({ ...tpl, windowStartLocal: '17:00', windowEndLocal: '15:00' })
      ).status,
    ).toBe(400);
    const created = await agent
      .post(`/venues/${venue.id}/offer-templates`)
      .send(tpl);
    expect(created.status).toBe(201);
    expect(
      (
        await agent
          .patch(`/offer-templates/${created.body.id}`)
          .send({ windowStartLocal: '18:00', windowEndLocal: '18:00' })
      ).status,
    ).toBe(400);
  });

  it('publishTimeLocal: create persists it; create without it defaults to 10:00; PATCH updates it; PATCH 14:30 → 400', async () => {
    const { owner, venue, chain } = await seedVenueWithOwner();
    const agent = await ownerAgent(owner.email);

    const withHour = await agent
      .post(`/venues/${venue.id}/offer-templates`)
      .send({ ...tpl, publishTimeLocal: '14:00' });
    expect(withHour.status).toBe(201);
    expect(withHour.body.publishTimeLocal).toBe('14:00');

    const withoutHour = await agent
      .post(`/chains/${chain.id}/offer-templates`)
      .send(tpl);
    expect(withoutHour.status).toBe(201);
    expect(withoutHour.body.publishTimeLocal).toBe('10:00');

    const patched = await agent
      .patch(`/offer-templates/${withHour.body.id}`)
      .send({ publishTimeLocal: '16:00' });
    expect(patched.status).toBe(200);
    expect(patched.body.publishTimeLocal).toBe('16:00');

    const rejected = await agent
      .patch(`/offer-templates/${withHour.body.id}`)
      .send({ publishTimeLocal: '14:30' });
    expect(rejected.status).toBe(400);
  });

  it('publishMode: create persists MANUAL; default create is AUTO; PATCH toggles it; response carries it', async () => {
    const { chain, owner, venue } = await seedVenueWithOwner();
    const agent = await ownerAgent(owner.email);

    // MANUAL create may carry an empty schedule.
    const manual = await agent
      .post(`/venues/${venue.id}/offer-templates`)
      .send({ ...tpl, publishMode: 'MANUAL', daysOfWeek: [] });
    expect(manual.status).toBe(201);
    expect(manual.body.publishMode).toBe('MANUAL');
    expect(manual.body.daysOfWeek).toEqual([]);

    // PATCH back to AUTO — needs ≥1 weekday to satisfy autoNeedsDays.
    const toAuto = await agent
      .patch(`/offer-templates/${manual.body.id}`)
      .send({ publishMode: 'AUTO', daysOfWeek: [1, 2] });
    expect(toAuto.status).toBe(200);
    expect(toAuto.body.publishMode).toBe('AUTO');

    // AUTO with an empty schedule is rejected.
    expect(
      (
        await agent
          .patch(`/offer-templates/${manual.body.id}`)
          .send({ publishMode: 'AUTO', daysOfWeek: [] })
      ).status,
    ).toBe(400);

    // A create without publishMode defaults to AUTO.
    const auto = await agent
      .post(`/chains/${chain.id}/offer-templates`)
      .send(tpl);
    expect(auto.status).toBe(201);
    expect(auto.body.publishMode).toBe('AUTO');
  });

  it('DB backstop: a partial PATCH flipping AUTO without days cannot land an inert empty-schedule AUTO template', async () => {
    const { owner, venue } = await seedVenueWithOwner();
    const agent = await ownerAgent(owner.email);

    // MANUAL with no schedule — legal, cron skips it, venue publishes by hand.
    const manual = await agent
      .post(`/venues/${venue.id}/offer-templates`)
      .send({ ...tpl, publishMode: 'MANUAL', daysOfWeek: [] });
    expect(manual.status).toBe(201);

    // The autoNeedsDays refine can't see the STORED empty days on a partial
    // PATCH that carries only publishMode — the offer_templates_auto_needs_days
    // CHECK is the backstop that keeps this AUTO+[] row from ever existing.
    const flip = await agent
      .patch(`/offer-templates/${manual.body.id}`)
      .send({ publishMode: 'AUTO' });
    expect(flip.status).toBeGreaterThanOrEqual(400);

    // The atomic UPDATE failed → the row is untouched, still MANUAL.
    const list = await agent.get(`/venues/${venue.id}/offer-templates`);
    const row = (list.body as { id: string; publishMode: string }[]).find(
      (t) => t.id === manual.body.id,
    );
    expect(row?.publishMode).toBe('MANUAL');
  });

  it('400 on bad HH:MM; 401 unauthenticated', async () => {
    const { owner, venue } = await seedVenueWithOwner();
    const agent = await ownerAgent(owner.email);
    expect(
      (
        await agent
          .post(`/venues/${venue.id}/offer-templates`)
          .send({ ...tpl, windowStartLocal: '25:00' })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app.getHttpServer())
          .post(`/venues/${venue.id}/offer-templates`)
          .send(tpl)
      ).status,
    ).toBe(401);
  });

  // ── category lines ────────────────────────────────────────────────────

  const stdLine = { category: 'STANDARD', bagCount: 3, price: 400 };
  const gurmanLine = { category: 'GURMAN', bagCount: 1, price: 800 };

  async function liveLines(templateId: string) {
    return db
      .select()
      .from(offerTemplateLines)
      .where(
        and(
          eq(offerTemplateLines.templateId, templateId),
          isNull(offerTemplateLines.deletedAt),
        ),
      );
  }

  it('create with lines → 201, lines echoed in ladder order, rows persisted', async () => {
    const { owner, venue } = await seedVenueWithOwner();
    const agent = await ownerAgent(owner.email);
    // Sent GURMAN-first — the response must come back ladder-ordered.
    const created = await agent
      .post(`/venues/${venue.id}/offer-templates`)
      .send({ ...tpl, lines: [gurmanLine, stdLine] });
    expect(created.status).toBe(201);
    expect(created.body.lines).toEqual([stdLine, gurmanLine]);
    const rows = await liveLines(created.body.id);
    expect(rows.length).toBe(2);
    const gurman = rows.find((r) => r.category === 'GURMAN');
    expect(gurman?.price).toBe(800);
    expect(gurman?.bagCount).toBe(1);
  });

  it('create response carries NO legacy head fields — the ladder is the only shape', async () => {
    const { owner, venue } = await seedVenueWithOwner();
    const agent = await ownerAgent(owner.email);
    const created = await agent
      .post(`/venues/${venue.id}/offer-templates`)
      .send({ ...tpl, lines: [gurmanLine, stdLine] });
    expect(created.status).toBe(201);
    expect(created.body.lines).toEqual([stdLine, gurmanLine]);
    expect(created.body).not.toHaveProperty('bagCount');
    expect(created.body).not.toHaveProperty('price');
    expect(created.body).not.toHaveProperty('categoryLabel');
  });

  it('create without lines → 400 (lines are mandatory — no legacy path)', async () => {
    const { owner, venue } = await seedVenueWithOwner();
    const agent = await ownerAgent(owner.email);
    const { lines: _lines, ...noLines } = tpl;
    expect(
      (await agent.post(`/venues/${venue.id}/offer-templates`).send(noLines))
        .status,
    ).toBe(400);
  });

  it('create with a GURMAN price below its range → 422 BAG_PRICE_OUT_OF_RANGE, nothing persisted', async () => {
    const { owner, venue } = await seedVenueWithOwner();
    const agent = await ownerAgent(owner.email);
    // 400 RSD is outside GURMAN's 701–1000.
    const rejected = await agent
      .post(`/venues/${venue.id}/offer-templates`)
      .send({
        ...tpl,
        lines: [{ category: 'GURMAN', bagCount: 1, price: 400 }],
      });
    expect(rejected.status).toBe(422);
    expect(rejected.body.code).toBe('BAG_PRICE_OUT_OF_RANGE');
    // The rejected create must not have consumed the one-live-override slot.
    expect(
      (
        await agent
          .post(`/venues/${venue.id}/offer-templates`)
          .send({ ...tpl, lines: [stdLine] })
      ).status,
    ).toBe(201);
  });

  it('PATCH with lines = full replace: update in place, soft-delete removed, insert new; PATCH without lines leaves them alone', async () => {
    const { owner, venue } = await seedVenueWithOwner();
    const agent = await ownerAgent(owner.email);
    const created = await agent
      .post(`/venues/${venue.id}/offer-templates`)
      .send({ ...tpl, lines: [stdLine, gurmanLine] });
    expect(created.status).toBe(201);
    const id = created.body.id;

    // Replace: STANDARD price changes, GURMAN drops, PREMIUM appears.
    const premiumLine = { category: 'PREMIUM', bagCount: 2, price: 600 };
    const patched = await agent
      .patch(`/offer-templates/${id}`)
      .send({ lines: [{ ...stdLine, price: 450 }, premiumLine] });
    expect(patched.status).toBe(200);
    expect(patched.body.lines).toEqual([
      { ...stdLine, price: 450 },
      premiumLine,
    ]);

    const live = await liveLines(id);
    expect(live.length).toBe(2);
    expect(live.find((r) => r.category === 'STANDARD')?.price).toBe(450);
    // The dropped GURMAN row is soft-deleted, not hard-deleted.
    const all = await db
      .select()
      .from(offerTemplateLines)
      .where(eq(offerTemplateLines.templateId, id));
    const dropped = all.find((r) => r.category === 'GURMAN');
    expect(dropped?.deletedAt).not.toBeNull();

    // A head-only PATCH must not touch the lines.
    const headOnly = await agent
      .patch(`/offer-templates/${id}`)
      .send({ bagCount: 9 });
    expect(headOnly.status).toBe(200);
    expect(headOnly.body.lines).toEqual([
      { ...stdLine, price: 450 },
      premiumLine,
    ]);

    // An out-of-range replace is refused and changes nothing.
    const rejected = await agent
      .patch(`/offer-templates/${id}`)
      .send({ lines: [{ category: 'PREMIUM', bagCount: 1, price: 400 }] });
    expect(rejected.status).toBe(422);
    expect(rejected.body.code).toBe('BAG_PRICE_OUT_OF_RANGE');
    expect((await liveLines(id)).length).toBe(2);
  });

  it('GET /bag-categories (any staff role) → the 3 seeded ranges in ladder order; 401 unauthenticated', async () => {
    const { chain, venue } = await seedVenueWithOwner();
    const passwordHash = await argon2.hash('pw', { type: argon2.argon2id });
    const [staff] = await db
      .insert(users)
      .values({
        chainId: chain.id,
        email: `bc${seq}@x.test`,
        passwordHash,
        name: 'S',
        role: 'VENUE_STAFF',
      })
      .returning();
    if (!staff) throw new Error('staff');
    await db.insert(userVenues).values({ userId: staff.id, venueId: venue.id });
    const staffAgent = request.agent(app.getHttpServer());
    await staffAgent
      .post('/auth/login')
      .send({ email: staff.email, password: 'pw' });
    const res = await staffAgent.get('/bag-categories');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      { category: 'STANDARD', minPrice: 200, maxPrice: 500 },
      { category: 'PREMIUM', minPrice: 501, maxPrice: 700 },
      { category: 'GURMAN', minPrice: 701, maxPrice: 1000 },
    ]);
    expect(
      (await request(app.getHttpServer()).get('/bag-categories')).status,
    ).toBe(401);
  });

  it('IDOR: owner B PATCHing venue A template with lines → 404, lines untouched', async () => {
    const a = await seedVenueWithOwner();
    const b = await seedVenueWithOwner();
    const agentA = await ownerAgent(a.owner.email);
    const created = await agentA
      .post(`/venues/${a.venue.id}/offer-templates`)
      .send({ ...tpl, lines: [stdLine] });
    expect(created.status).toBe(201);
    const agentB = await ownerAgent(b.owner.email);
    expect(
      (
        await agentB
          .patch(`/offer-templates/${created.body.id}`)
          .send({ lines: [{ ...stdLine, price: 450 }] })
      ).status,
    ).toBe(404);
    expect((await liveLines(created.body.id))[0]?.price).toBe(400);
  });
});
