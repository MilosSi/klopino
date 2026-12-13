// deploy/scripts/create-admin.mjs — one-shot: ensure the platform ADMIN exists.
//
// Ships INSIDE the API image at /app/deploy/create-admin.mjs (see
// deploy/api/Dockerfile) so it reuses the image's own @so/db, drizzle, postgres
// and argon2 — no extra tooling on the server. Run per environment from the
// stack directory (DATABASE_URL comes from the stack's .env via env_file):
//
//   cd /srv/klopino/<env> && ADMIN_EMAIL=… ADMIN_PASSWORD=… \
//     docker compose run --rm --no-deps \
//       -e ADMIN_EMAIL -e ADMIN_PASSWORD api node /app/deploy/create-admin.mjs
//
// CLAUDE.md: "the first admin is seeded; every other admin is minted by an
// admin" — on a fresh prod/staging DB (no dev seed) this IS the seed path.
// Idempotent on email (live rows only): a missing account is inserted with
// role ADMIN / chain_id NULL (the only row shape the users_admin_no_chain
// CHECK allows for a chainless user); an existing one gets its password hash
// replaced and its role forced to ADMIN — so the same command doubles as
// "reset the superadmin password". Hashing = argon2id with the argon2
// defaults, exactly what apps/api PasswordService.hash() uses, so login
// verifies it. The password is never printed or logged.
import argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import { createDbClient } from '@so/db/client';
import { users } from '@so/db/schema';

function requireEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    process.stderr.write(`create-admin: ${name} is required\n`);
    process.exit(2);
  }
  return value;
}

const databaseUrl = requireEnv('DATABASE_URL');
const email = requireEnv('ADMIN_EMAIL').toLowerCase();
const password = requireEnv('ADMIN_PASSWORD');
if (password.length < 12) {
  process.stderr.write('create-admin: ADMIN_PASSWORD must be at least 12 characters\n');
  process.exit(2);
}

const db = createDbClient(databaseUrl, { max: 1 });
try {
  // Same options as apps/api/src/auth/password.service.ts.
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const now = new Date();
  const existing = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(and(eq(users.email, email), isNull(users.deletedAt)))
    .limit(1);

  if (existing.length === 0) {
    await db.insert(users).values({
      email,
      name: 'Platform Admin',
      role: 'ADMIN',
      chainId: null,
      passwordHash,
      passwordSetAt: now,
    });
    process.stdout.write(`admin created: ${email}\n`);
  } else {
    const [row] = existing;
    await db
      .update(users)
      .set({ passwordHash, role: 'ADMIN', chainId: null, passwordSetAt: now, updatedAt: now })
      .where(eq(users.id, row.id));
    process.stdout.write(
      `admin ensured: ${email}${row.role === 'ADMIN' ? '' : ` (role ${row.role} -> ADMIN)`}\n`,
    );
  }
} finally {
  await db.$client.end();
}
