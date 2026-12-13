// Dev-only: publish fresh PUBLISHED daily offers for every active venue for the
// CURRENT Belgrade date, with a pickup window in the near future so they show in
// buyer browse (date = today + windowEnd > now) and are reservable (reserveOpen =
// now < windowEnd). Idempotent per (venue, date). Re-run any day for screenshots.
// Usage (local dev database only): node scripts/dev-seed-offers.mjs
import postgres from 'postgres';
import { resolveDevDatabaseUrl } from '../packages/db/dist/testing.js';
import { uuidv7 } from 'uuidv7';

const sql = postgres(resolveDevDatabaseUrl());

const now = new Date();
// Belgrade calendar date as YYYY-MM-DD (sv-SE renders ISO order).
const date = now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Belgrade' });
const windowStart = new Date(now.getTime() + 30 * 60_000); // +30 min
const windowEnd = new Date(now.getTime() + 4 * 3_600_000); // +4 h

const variants = [
  { bags: 5, price: 450 },
  { bags: 3, price: 500 },
  { bags: 8, price: 350 },
  { bags: 2, price: 600 },
  { bags: 6, price: 400 },
];

const venues = await sql`
  select v.id, v.chain_id, v.name
  from venues v
  where v.deleted_at is null and v.status in ('ACTIVE', 'ONBOARDING')
  order by v.created_at`;

let i = 0;
const results = [];
for (const v of venues) {
  // Prefer the venue's own override, else the chain default — for category + provenance.
  const [tpl] = await sql`
    select id from offer_templates
    where active = true and deleted_at is null
      and (venue_id = ${v.id} or chain_id = ${v.chain_id})
    order by (venue_id is not null) desc
    limit 1`;
  const variant = variants[i % variants.length];
  i += 1;
  await sql`
    insert into daily_offers
      (id, venue_id, template_id, date, bag_count_total, bag_count_remaining, price, window_start_utc, window_end_utc, status)
    values
      (${uuidv7()}, ${v.id}, ${tpl?.id ?? null}, ${date}, ${variant.bags}, ${variant.bags}, ${variant.price}, ${windowStart}, ${windowEnd}, 'PUBLISHED')
    on conflict (venue_id, date) where deleted_at is null
    do update set
      bag_count_total = excluded.bag_count_total,
      bag_count_remaining = excluded.bag_count_remaining,
      price = excluded.price,
      window_start_utc = excluded.window_start_utc,
      window_end_utc = excluded.window_end_utc,
      status = 'PUBLISHED',
      template_id = excluded.template_id`;
  results.push({ venue: v.name, bags: variant.bags, price: variant.price, hasTemplate: !!tpl });
}

console.log(`date=${date}  window=${windowStart.toISOString()} → ${windowEnd.toISOString()}`);
console.table(results);
await sql.end();
