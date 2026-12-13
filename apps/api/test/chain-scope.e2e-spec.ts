import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import { chains, users } from '@so/db/schema';
import argon2 from 'argon2';
import request from 'supertest';

import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

// Route-table IDOR coverage for the WHOLE `chains/:chainId/*` surface — pins
// every route behind ChainScopeGuard so a renamed param, or a new route added
// without the guard, cannot silently leak a foreign chain's data. Driven from
// an array of {method, path}: covering a new route is a one-line addition.
//
// ChainScopeGuard runs BEFORE ParseUUIDPipe and body/query validation (guards
// run ahead of pipes in Nest's request lifecycle), so a foreign :chainId alone
// is enough to 404 — POST/PATCH bodies can be empty and the other path params
// (:id/:venueId) can be a well-formed but non-existent id; the handler is
// never reached to care.
describe.skipIf(!process.env.RUN_DB_TESTS)(
  'Chain-scoped route table (e2e, DB) — IDOR coverage',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      })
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

    let seq = 0;
    let chainAId: string;
    let ownerAEmail: string;
    let ownerBEmail: string;

    async function seedChainWithOwner() {
      const pib = `93${String(seq++).padStart(6, '0')}`;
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
          email: `rt${seq}@x.test`,
          passwordHash,
          name: 'O',
          role: 'CHAIN_OWNER',
        })
        .returning();
      if (!owner) throw new Error('owner');
      return { chain, owner };
    }

    async function loginAgent(email: string) {
      const agent = request.agent(app.getHttpServer());
      await agent.post('/auth/login').send({ email, password: 'pw' });
      return agent;
    }

    beforeEach(async () => {
      await truncateTestTables(db, [
        'chains',
        'venues',
        'users',
        'user_venues',
      ]);
      const a = await seedChainWithOwner();
      const b = await seedChainWithOwner();
      chainAId = a.chain.id;
      ownerAEmail = a.owner.email;
      ownerBEmail = b.owner.email;
    });

    // A well-formed but non-existent id for the routes' OTHER path params
    // (:id/:venueId) — never actually looked up, since the guard denies on
    // :chainId before the handler runs.
    const DUMMY_ID = '00000000-0000-0000-0000-000000000000';

    const ROUTES: {
      label: string;
      method: 'get' | 'post' | 'patch';
      path: (chainId: string) => string;
    }[] = [
      {
        label: 'GET /chains/:chainId/settings',
        method: 'get',
        path: (c) => `/chains/${c}/settings`,
      },
      {
        label: 'PATCH /chains/:chainId/settings',
        method: 'patch',
        path: (c) => `/chains/${c}/settings`,
      },
      {
        label: 'POST /chains/:chainId/logo-upload-url',
        method: 'post',
        path: (c) => `/chains/${c}/logo-upload-url`,
      },
      {
        label: 'POST /chains/:chainId/offer-templates',
        method: 'post',
        path: (c) => `/chains/${c}/offer-templates`,
      },
      {
        label: 'GET /chains/:chainId/invoices',
        method: 'get',
        path: (c) => `/chains/${c}/invoices`,
      },
      {
        label: 'GET /chains/:chainId/invoices/:id/pdf',
        method: 'get',
        path: (c) => `/chains/${c}/invoices/${DUMMY_ID}/pdf`,
      },
      {
        label: 'GET /chains/:chainId/performance',
        method: 'get',
        path: (c) => `/chains/${c}/performance`,
      },
      {
        label: 'GET /chains/:chainId/performance/venues/:venueId',
        method: 'get',
        path: (c) => `/chains/${c}/performance/venues/${DUMMY_ID}`,
      },
    ];

    it.each(ROUTES)(
      'foreign CHAIN_OWNER gets 404: $label',
      async ({ method, path }) => {
        const agentB = await loginAgent(ownerBEmail);
        const res = await agentB[method](path(chainAId)).send({});
        expect(res.status).toBe(404);
      },
    );

    it('positive control: the chain OWNER gets a non-404 on GET /chains/:own/performance', async () => {
      const agentA = await loginAgent(ownerAEmail);
      const res = await agentA
        .get(`/chains/${chainAId}/performance`)
        .query({ from: '2026-07-01', to: '2026-07-10' });
      expect(res.status).toBe(200);
    });
  },
);
