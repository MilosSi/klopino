// Dev-only: generate a distinct logo per chain, upload to MinIO, set chains.logo_key
// so buyer cards render a real image (the card logo IS the chain logo). Idempotent.
// Usage (local dev database only): node scripts/dev-seed-chain-logos.mjs
import postgres from 'postgres';
import { resolveDevDatabaseUrl } from '../packages/db/dist/testing.js';
import sharp from 'sharp';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const sql = postgres(resolveDevDatabaseUrl());
const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
  region: process.env.S3_REGION ?? 'us-east-1',
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? 'minioadmin',
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? 'minioadmin',
  },
  forcePathStyle: true,
});
const BUCKET = process.env.S3_BUCKET ?? 'klopino';

// A distinct look per chain name; anything not matched gets a neutral fallback.
const THEMES = [
  { match: /primer/i, color: '#E0913A', letter: 'P' },
  { match: /uzorak/i, color: '#C8912A', letter: 'U' },
  { match: /kutak/i, color: '#2E7D5B', letter: 'K' },
];
const fallback = { color: '#6B7280', letter: '•' };

function svg({ color, letter }, sub) {
  return Buffer.from(`<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">
    <rect width="512" height="512" rx="96" fill="${color}"/>
    <text x="256" y="270" font-family="Arial, Helvetica, sans-serif" font-size="300"
      font-weight="700" fill="#ffffff" text-anchor="middle" dominant-baseline="central">${letter}</text>
    <text x="256" y="440" font-family="Arial, Helvetica, sans-serif" font-size="34"
      fill="#ffffffcc" text-anchor="middle">${sub}</text>
  </svg>`);
}

const chains = await sql`select id, name from chains where deleted_at is null order by name`;
const out = [];
for (const chain of chains) {
  const theme = THEMES.find((t) => t.match.test(chain.name)) ?? fallback;
  const png = await sharp(svg(theme, chain.name.slice(0, 22)))
    .png()
    .toBuffer();
  const key = `chain-logos/${chain.id}/logo.png`;
  await s3.send(
    new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: png, ContentType: 'image/png' }),
  );
  await sql`update chains set logo_key = ${key} where id = ${chain.id}`;
  out.push({ chain: chain.name, letter: theme.letter, bytes: png.length, key });
}
console.table(out);
await sql.end();
