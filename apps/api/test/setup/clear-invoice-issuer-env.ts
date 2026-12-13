/**
 * No-config e2e helper. MUST be the FIRST import of the spec:
 * ConfigModule.forRoot() reads env at AppModule IMPORT time, so clearing in a
 * beforeAll is too late. Empty strings (not `delete`) because ConfigModule
 * falls back to the .env FILE for missing keys and process.env wins.
 */
process.env.INVOICE_ISSUER_NAME = '';
process.env.INVOICE_ISSUER_ADDRESS = '';
process.env.INVOICE_ISSUER_REG_NUMBER = '';
process.env.INVOICE_ISSUER_PIB = '';
process.env.INVOICE_ISSUER_BANK = '';
process.env.INVOICE_ISSUER_ACCOUNT = '';
