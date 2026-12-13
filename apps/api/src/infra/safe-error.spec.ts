import { DrizzleQueryError } from 'drizzle-orm/errors';
import { safeError, safeErrorSummary, scrubSentryEvent } from './safe-error';

// What a failed INSERT into buyers looks like: drizzle puts every bound value
// into the message (and keeps them on .params); the postgres cause carries the
// offending value in `detail` and the bound values in `parameters`.
function failedBuyerInsert(): DrizzleQueryError {
  const cause = Object.assign(
    new Error(
      'duplicate key value violates unique constraint "buyers_email_unique"',
    ),
    {
      name: 'PostgresError',
      code: '23505',
      constraint_name: 'buyers_email_unique',
      table_name: 'buyers',
      detail: 'Key (email)=(ana@example.com) already exists.',
      parameters: [
        'ana@example.com',
        '$argon2id$v=19$secret-hash',
        '+381601234567',
      ],
    },
  );
  return new DrizzleQueryError(
    'insert into "buyers" ("email", "password_hash", "phone") values ($1, $2, $3)',
    ['ana@example.com', '$argon2id$v=19$secret-hash', '+381601234567'],
    cause,
  );
}

const SECRETS = ['ana@example.com', 'secret-hash', '381601234567'];

describe('safeError', () => {
  it('keeps the SQL shape and postgres diagnostics, drops every bound value', () => {
    const safe = safeError(failedBuyerInsert());
    const serialized = JSON.stringify(safe);
    for (const secret of SECRETS) expect(serialized).not.toContain(secret);
    expect(safe.message).toContain('insert into "buyers"');
    expect(safe.cause).toMatchObject({
      type: 'PostgresError',
      code: '23505',
      constraint: 'buyers_email_unique',
      table: 'buyers',
    });
  });

  it('scrubs the stack as well, which repeats the message', () => {
    const safe = safeError(failedBuyerInsert());
    expect(safe.stack).toBeDefined();
    for (const secret of SECRETS) expect(safe.stack).not.toContain(secret);
    expect(safe.stack).toMatch(/\n\s+at /);
  });

  it('passes ordinary errors through unchanged', () => {
    const safe = safeError(new TypeError('cannot read x of undefined'));
    expect(safe).toMatchObject({
      type: 'TypeError',
      message: 'cannot read x of undefined',
    });
  });

  it('never stringifies a thrown non-Error value', () => {
    expect(safeError('ana@example.com')).toEqual({
      type: 'string',
      message: '[non-Error thrown]',
    });
  });

  it('bounds the cause chain', () => {
    const loop = new Error('outer');
    loop.cause = loop;
    expect(() => JSON.stringify(safeError(loop))).not.toThrow();
  });
});

describe('safeErrorSummary', () => {
  it('is a one-line, value-free description suitable for storing', () => {
    const summary = safeErrorSummary(failedBuyerInsert());
    for (const secret of SECRETS) expect(summary).not.toContain(secret);
    expect(summary).toMatch(/^DrizzleQueryError: Failed query/);
  });
});

describe('scrubSentryEvent', () => {
  it('removes bound values from exception messages before they leave the process', () => {
    const message = failedBuyerInsert().message;
    const event = scrubSentryEvent({
      message,
      exception: { values: [{ type: 'DrizzleQueryError', value: message }] },
    });
    const serialized = JSON.stringify(event);
    for (const secret of SECRETS) expect(serialized).not.toContain(secret);
  });
});
