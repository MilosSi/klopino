# 0003 — The Drizzle schema is the single source for types and validation

Status: accepted.

## Context

The same shapes appear in the database, the API's validation, the API's responses, the web app
and the mobile app. Keeping hand-written copies in sync is where drift and leaks come from: a
column added to a table shows up in a response nobody reviewed.

## Decision

- Tables and enums are defined once with Drizzle in `packages/db/src/schema/`. Enum values come
  from `packages/domain/src/enums.ts`.
- `packages/contracts` derives Zod schemas from those tables with drizzle-zod and narrows them
  per endpoint: every request and every response has an explicit schema that lists its fields.
- The API validates every input with a global Zod pipe and passes every output through a global
  serializer that strips anything not in the response schema.
- The frontends import only `contracts` (types and form validation), never the database package
  or the domain package. A lint rule enforces this.

## Consequences

- A new column is invisible to clients until someone adds it to a response schema on purpose.
- Client-side form validation and server-side validation use the same schemas (for example the
  chain tax-ID and email rules).
- The frontends trust the API's serializer and only type-cast responses; they do not re-parse
  them at runtime. A contract change shows up as a type error in the clients at build time; a
  client built against an older contract is not protected at runtime.
- `contracts` depends on the table definitions (pg-core metadata only, no client), which ties the
  API's wire format to the schema package. Where the two must differ, the contract overrides the
  field explicitly.
