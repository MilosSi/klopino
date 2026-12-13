// Side-effect setup imported BEFORE app.module: ConfigModule reads env at
// import time. Only a documentation address is allowed, so the loopback
// address supertest connects from is NOT on the list.
process.env.ADMIN_IP_ALLOWLIST = '203.0.113.7';
