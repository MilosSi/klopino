import './setup/admin-ip-allowlist';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { type DbClient } from '@so/db/client';
import { truncateTestTables } from '@so/db/testing';
import { chains, users } from '@so/db/schema';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { TokenService } from './../src/auth/token.service';
import { configureApp } from './../src/bootstrap';
import { validateEnv } from './../src/config/env';
import { DB_CLIENT } from './../src/db/db.module';

// With ADMIN_IP_ALLOWLIST set, an admin session works only from the listed
// addresses — on admin routes and on shared staff routes alike.
describe.skipIf(!process.env.RUN_DB_TESTS)(
  'ADMIN_IP_ALLOWLIST (e2e, DB)',
  () => {
    let app: NestExpressApplication;
    let db: DbClient;
    let tokens: TokenService;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      db = moduleRef.get<DbClient>(DB_CLIENT);
      tokens = moduleRef.get(TokenService);
      app = moduleRef.createNestApplication<NestExpressApplication>({
        bufferLogs: true,
      });
      configureApp(app, validateEnv(process.env));
      await app.init();
    });
    afterAll(async () => app.close());

    beforeEach(async () => {
      await truncateTestTables(db, ['chains', 'users']);
    });

    async function tokenFor(role: 'ADMIN' | 'CHAIN_OWNER'): Promise<string> {
      let chainId: string | null = null;
      if (role !== 'ADMIN') {
        const [chain] = await db
          .insert(chains)
          .values({
            name: 'C',
            pib: '93000001',
            registrationNumber: '93000001',
          })
          .returning();
        if (!chain) throw new Error('chain');
        chainId = chain.id;
      }
      const [user] = await db
        .insert(users)
        .values({
          email: `${role.toLowerCase()}@example.com`,
          name: role,
          role,
          chainId,
          passwordHash: 'unused',
        })
        .returning();
      if (!user) throw new Error('user');
      return tokens.signAccess({ sub: user.id, kind: 'USER' });
    }

    it('refuses an admin from an unlisted address on an admin route', async () => {
      const token = await tokenFor('ADMIN');
      const res = await request(app.getHttpServer())
        .get('/admin/metrics')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
    });

    it('refuses an admin from an unlisted address on a shared staff route', async () => {
      const token = await tokenFor('ADMIN');
      const res = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
    });

    it('does not restrict non-admin staff', async () => {
      const token = await tokenFor('CHAIN_OWNER');
      const res = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
    });
  },
);
