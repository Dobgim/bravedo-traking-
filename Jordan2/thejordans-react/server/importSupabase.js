/*
 * Copies the data of the old Supabase database into this one: settings,
 * shipments, tracking history, delivery photos, quote requests, newsletter
 * subscribers and the email log. Reading the old data needs the old /admin
 * sign-in (email + password); nothing else.
 *
 * Used by Admin → Settings → "Bring back data from the old system"
 * (POST /api/admin/import-old) and by tools/import-from-supabase.mjs.
 * Rows that already exist (same id) are left alone, so running it twice is safe.
 */
import { tx } from './db.js';

// The old project's address and its publishable (browser) key, which were
// already public in the old website's pages. Without the old admin password
// they give access to nothing but the public tracking functions.
const OLD_URL = process.env.SUPABASE_URL || 'https://suvtbbxlkxmyylrcobhy.supabase.co';
const OLD_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_syZYsnM2tsX6L45hJ3EKSg_FuZ8HKQt';

const TABLES = [
  ['settings', 'id'],
  ['shipments', 'created_at'],
  ['shipment_events', 'created_at'],
  ['event_photos', 'created_at'],
  ['quotes', 'created_at'],
  ['subscribers', 'created_at'],
  ['email_log', 'created_at'],
];

async function signIn(base, key, email, password) {
  let res;
  try {
    res = await fetch(`${base}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    throw Object.assign(new Error('The old database could not be reached.'), { status: 502 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = String(data.error_description || data.msg || data.message || '');
    throw Object.assign(
      new Error(/invalid login credentials/i.test(msg) ? 'The old admin email or password is incorrect.' : `Could not sign in to the old database: ${msg || res.status}`),
      { status: 400 }
    );
  }
  return data.access_token;
}

async function readAll(base, key, token, table, order) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const res = await fetch(`${base}/rest/v1/${table}?select=*&order=${order}.asc`, {
      headers: { apikey: key, Authorization: `Bearer ${token}`, Range: `${from}-${from + 999}`, 'Range-Unit': 'items' },
    });
    if (res.status === 404 || res.status === 400) return rows; // table not in the old database
    if (res.status === 401 || res.status === 403) {
      throw Object.assign(new Error(`The old database refused access to ${table}. Use an account that was an admin there.`), { status: 400 });
    }
    if (!res.ok && res.status !== 206) throw new Error(`Reading ${table} from the old database failed (${res.status}).`);
    const page = await res.json();
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

/** Inserts many rows at once; only columns both databases have. Returns how many were new. */
async function insertRows(t, table, rows, { skip = [], conflict = 'do nothing' } = {}) {
  if (!rows.length) return 0;
  const have = new Set(
    (await t.query("select column_name from information_schema.columns where table_schema = 'public' and table_name = $1", [table])).map(
      (r) => r.column_name
    )
  );
  const keys = new Set();
  rows.forEach((r) => Object.keys(r).forEach((k) => keys.add(k)));
  const cols = [...keys].filter((k) => have.has(k) && !skip.includes(k));
  let added = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500).map((r) => Object.fromEntries(cols.map((c) => [c, r[c] ?? null])));
    const list = cols.join(', ');
    const out = await t.query(
      `insert into public.${table} (${list})
       select ${list} from jsonb_populate_recordset(null::public.${table}, $1::jsonb)
       on conflict ${conflict} returning 1`,
      [JSON.stringify(chunk)]
    );
    added += out.length;
  }
  return added;
}

/** Copies everything; returns { read: {table: n}, added: {table: n} }. */
export async function importFromSupabase({ email, password, url = OLD_URL, key = OLD_KEY }) {
  const base = String(url).replace(/\/+$/, '');
  if (!email || !password) throw Object.assign(new Error('Enter the email and password you used on the old admin dashboard.'), { status: 400 });
  const token = await signIn(base, key, String(email).trim(), String(password));

  const data = {};
  for (const [table, order] of TABLES) data[table] = await readAll(base, key, token, table, order);
  const read = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length]));

  const added = await tx(async (t) => {
    const out = {};
    // keep the old dates, distances and history exactly as they were
    await t.query('alter table public.shipments disable trigger user');
    await t.query('alter table public.shipment_events disable trigger user');

    const s = data.settings[0];
    if (s) {
      const have = new Set(
        (await t.query("select column_name from information_schema.columns where table_schema = 'public' and table_name = 'settings'")).map(
          (r) => r.column_name
        )
      );
      const keys = Object.keys(s).filter((k) => have.has(k) && !['id', 'updated_at'].includes(k) && s[k] !== null);
      if (keys.length) {
        await t.query(`update public.settings set ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')} where id = 1`, keys.map((k) => s[k]));
      }
      out.settings = 1;
    }
    out.shipments = await insertRows(t, 'shipments', data.shipments, { conflict: '(id) do nothing' });
    out.shipment_events = await insertRows(t, 'shipment_events', data.shipment_events, { conflict: '(id) do nothing' });
    out.event_photos = await insertRows(t, 'event_photos', data.event_photos, { conflict: '(event_id) do nothing' });
    out.quotes = await insertRows(t, 'quotes', data.quotes, { conflict: '(id) do nothing' });
    out.subscribers = await insertRows(t, 'subscribers', data.subscribers);
    // the email log has no shared ids: copied only into an empty log
    const [{ n }] = await t.query('select count(*)::int as n from public.email_log');
    out.email_log = n ? 0 : await insertRows(t, 'email_log', data.email_log, { skip: ['id'] });

    // new invoice numbers continue after the highest imported one
    await t.query(`select setval('public.invoice_seq', greatest(1001, coalesce((
      select max(nullif(regexp_replace(invoice_number, '^.*-', ''), '')::bigint) from public.shipments
      where invoice_number ~ '-[0-9]+$'), 1000) + 1), false)`);

    await t.query('alter table public.shipments enable trigger user');
    await t.query('alter table public.shipment_events enable trigger user');
    return out;
  });
  return { read, added };
}
