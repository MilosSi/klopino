// deploy/scripts/bucket-cors.mjs — one-shot: apply the bucket CORS rule.
//
// Browser uploads (receipt/logo/avatar) POST presigned forms DIRECTLY to the
// bucket from the admin panel origin, so the bucket must answer CORS for it
// (mobile uploads are native fetch — no CORS). Ships INSIDE the API image at
// /app/deploy/bucket-cors.mjs and reuses its @aws-sdk/client-s3. Reads the
// stack's .env (S3_* + CORS_ORIGINS — the same origin list the API trusts):
//
//   cd /srv/klopino/<env> && docker compose run --rm --no-deps api node /app/deploy/bucket-cors.mjs
//
// Idempotent: PutBucketCors replaces the whole configuration; the script then
// reads it back and prints the applied rules.
import { GetBucketCorsCommand, PutBucketCorsCommand, S3Client } from '@aws-sdk/client-s3';

function requireEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    process.stderr.write(`bucket-cors: ${name} is required\n`);
    process.exit(2);
  }
  return value;
}

const bucket = requireEnv('S3_BUCKET');
const origins = requireEnv('CORS_ORIGINS')
  .split(',')
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);

const client = new S3Client({
  endpoint: requireEnv('S3_ENDPOINT'),
  region: requireEnv('S3_REGION'),
  credentials: {
    accessKeyId: requireEnv('S3_ACCESS_KEY_ID'),
    secretAccessKey: requireEnv('S3_SECRET_ACCESS_KEY'),
  },
  forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? 'true') !== 'false',
});

try {
  await applyCors();
} catch (error) {
  // e.g. MinIO answers 501 NotImplemented (it allows every origin by default);
  // a provider without the API needs its console instead — see deploy/README.md.
  const code = error?.Code ?? error?.name ?? 'Error';
  const status = error?.$metadata?.httpStatusCode ?? '-';
  process.stderr.write(`bucket-cors: ${code} (http ${status}) — ${error?.message ?? ''}\n`);
  process.exit(1);
}

async function applyCors() {
  await client.send(
    new PutBucketCorsCommand({
      Bucket: bucket,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: origins,
            AllowedMethods: ['GET', 'HEAD', 'POST', 'PUT'],
            AllowedHeaders: ['*'],
            ExposeHeaders: ['ETag'],
            MaxAgeSeconds: 3600,
          },
        ],
      },
    }),
  );
  const applied = await client.send(new GetBucketCorsCommand({ Bucket: bucket }));
  process.stdout.write(`bucket cors applied: ${bucket}\n`);
  process.stdout.write(`${JSON.stringify(applied.CORSRules ?? [], null, 2)}\n`);
}
