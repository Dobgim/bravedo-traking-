/*
 * One-time copy of the old Supabase data into the new database.
 *
 * Copies: settings, shipments (with tracking history and delivery photos),
 * quote requests, newsletter subscribers and the email log. Logins can't be
 * copied (Supabase never reveals passwords), so admins sign in with
 * ADMIN_EMAIL / ADMIN_PASSWORD and customers sign up again.
 *
 * You only need the website's admin login (the email + password you used on
 * /admin), not the Supabase account itself.
 *
 * Usage (PowerShell), with the new database's connection string:
 *   $env:DATABASE_URL="postgres://..."            # from Vercel → Storage → Neon
 *   $env:SUPABASE_URL="https://xxxx.supabase.co"
 *   $env:SUPABASE_ANON_KEY="sb_publishable_..."   # the old VITE_SUPABASE_ANON_KEY
 *   $env:SUPABASE_ADMIN_EMAIL="you@example.com"
 *   $env:SUPABASE_ADMIN_PASSWORD="..."
 *   node tools/import-from-supabase.mjs
 *
 * Rows that already exist (same id) are left alone, so it is safe to run twice.
 */
import { query, tx } from '../server/db.js';

const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_ADMIN_EMAIL, SUPABASE_ADMIN_PASSWORD } = process.env;
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_ADMIN_EMAIL || !SUPABASE_ADMIN_PASSWORD) {
  console.error('Set SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_ADMIN_EMAIL and SUPABASE_ADMIN_PASSWORD (see the top of this file).');
  process.exit(1);
}
if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) {
  console.warn('DATABASE_URL is not set: importing into the local development database (./.data/pglite).');
}
const base = SUPABASE_URL.replace(/\/+$/, '');

async function signIn() {
  const res = await fetch(`${base}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: SUPABASE_ADMIN_EMAIL, password: SUPABASE_ADMIN_PASSWORD }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Could not sign in to the old database: ${data.error_description || data.msg || res.status}`);
  return data.access_token;
}

async function readAll(token, table, order = 'created_at') {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const res = await fetch(`${base}/rest/v1/${table}?select=*&order=${order}.asc`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, Range: `${from}-${from + 999}`, 'Range-Unit': 'items' },
    });
    if (res.status === 404 || res.status === 400) {
      console.warn(`  (skipped ${table}: not available in the old database)`);
      return rows;
    }
    if (!res.ok && res.status !== 206) throw new Error(`Reading ${table} failed: ${res.status} ${await res.text()}`);
    const page = await res.json();
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

const columnsOf = async (t, table) =>
  new Set(
    (await t.query("select column_name from information_schema.columns where table_schema = 'public' and table_name = $1", [table])).map(
      (r) => r.column_name
    )
  );

async function insertRows(t, table, rows, { skip = [], conflict = 'id' } = {}) {
  if (!rows.length) return 0;
  const cols = await columnsOf(t, table);
  let n = 0;
  for (const row of rows) {
    const keys = Object.keys(row).filter((k) => cols.has(k) && !skip.includes(k));
    const values = keys.map((k) => (row[k] !== null && typeof row[k] === 'object' ? JSON.stringify(row[k]) : row[k]));
    const out = await t.query(
      `insert into public.${table} (${keys.join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')})
       on conflict ${conflict ? `(${conflict})` : ''} do nothing returning 1`,
      values
    );
    n += out.length;
  }
  return n;
}

const token = await signIn();
console.log('Signed in to the old database. Reading…');
const data = {
  settings: await readAll(token, 'settings', 'id'),
  shipments: await readAll(token, 'shipments'),
  shipment_events: await readAll(token, 'shipment_events'),
  event_photos: await readAll(token, 'event_photos'),
  quotes: await readAll(token, 'quotes'),
  subscribers: await readAll(token, 'subscribers'),
  email_log: await readAll(token, 'email_log'),
};
Object.entries(data).forEach(([k, v]) => console.log(`  ${k}: ${v.length}`));

await query('select 1'); // creates the new tables if needed
await tx(async (t) => {
  // keep the old dates, numbers and history exactly as they were
  for (const table of ['shipments', 'shipment_events']) await t.query(`alter table public.${table} disable trigger user`);
  try {
    if (data.settings[0]) {
      const cols = await columnsOf(t, 'settings');
      const s = data.settings[0];
      const keys = Object.keys(s).filter((k) => cols.has(k) && k !== 'id');
      if (keys.length) {
        await t.query(`update public.settings set ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')} where id = 1`, keys.map((k) => s[k]));
      }
    }
    console.log('Imported:');
    console.log('  shipments', await insertRows(t, 'shipments', data.shipments));
    console.log('  shipment_events', await insertRows(t, 'shipment_events', data.shipment_events));
    console.log('  event_photos', await insertRows(t, 'event_photos', data.event_photos, { conflict: 'event_id' }));
    console.log('  quotes', await insertRows(t, 'quotes', data.quotes));
    console.log('  subscribers', await insertRows(t, 'subscribers', data.subscribers, { conflict: '' }));
    // the email log has no shared ids: copied only into an empty log, so a second run adds nothing
    const [{ n: logged }] = await t.query('select count(*)::int as n from public.email_log');
    console.log('  email_log', logged ? 0 : await insertRows(t, 'email_log', data.email_log, { skip: ['id'], conflict: '' }));
    // new invoice numbers continue after the highest imported one
    await t.query(`select setval('public.invoice_seq', greatest(1001, coalesce((
      select max(nullif(regexp_replace(invoice_number, '^.*-', ''), '')::bigint) from public.shipments
      where invoice_number ~ '-[0-9]+$'), 1000) + 1), false)`);
  } finally {
    for (const table of ['shipments', 'shipment_events']) await t.query(`alter table public.${table} enable trigger user`);
  }
});
console.log('Done.');
process.exit(0);
