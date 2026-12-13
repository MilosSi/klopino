// Side-effect setup imported BEFORE app.module so the low rate limit is in
// process.env when ConfigModule.forRoot() reads it eagerly at import time.
process.env.RATE_LIMIT_LIMIT = '2';
process.env.RATE_LIMIT_TTL_MS = '60000';
