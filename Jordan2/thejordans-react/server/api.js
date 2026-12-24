/*
 * The website's API (Node.js). One handler for every /api/* request:
 *
 *   /api/public/<fn>     tracking, invoice, quotes, newsletter, delivery instructions (anyone)
 *   /api/auth/*          customer sign up / sign in / password reset
 *   /api/rpc/<fn>        the signed-in customer's wallet
 *   /api/admin/*         the admin dashboard (admins only)
 *
 * Runs on Vercel as a single serverless function (api/index.js) and
 * locally through server/index.js. The browser never talks to the database
 * directly: every request is checked here first.
 */
import { query, one, tx, callAs } from './db.js';
import {
  COOKIE,
  checkPassword,
  hashPassword,
  hashToken,
  newToken,
  parseCookies,
  readSession,
  sessionCookie,
  signSession,
} from './auth.js';
import { notifyShipment, sendAccountEmail, smtpConfigured } from './email.js';
import { importFromSupabase } from './importSupabase.js';

/* ------------------------------------------------------------------ */
/* helpers                                                              */
/* ------------------------------------------------------------------ */
class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const fail = (status, message, code) => {
  throw new HttpError(status, message, code);
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cleanEmail = (v) => String(v || '').trim().toLowerCase().slice(0, 160);
const str = (v, max = 500) => String(v ?? '').slice(0, max);
const uuid = (v) => (UUID_RE.test(String(v || '')) ? String(v) : fail(404, 'Not found.'));

let background = (promise) => promise.catch((err) => console.error('[background]', err));
try {
  const { waitUntil } = await import('@vercel/functions');
  if (process.env.VERCEL) background = (promise) => waitUntil(promise.catch((err) => console.error('[background]', err)));
} catch {
  /* not on Vercel */
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return req.body ? JSON.parse(req.body) : {};
    if (Buffer.isBuffer(req.body)) return req.body.length ? JSON.parse(req.body.toString('utf8')) : {};
    return req.body;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 6 * 1024 * 1024) fail(413, 'The request is too large.');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    fail(400, 'Invalid request.');
  }
}

function send(res, status, data, cookies = []) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (cookies.length) res.setHeader('Set-Cookie', cookies);
  res.end(JSON.stringify(data ?? null));
}

const isHttps = (req) =>
  String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' || !!req.socket?.encrypted || !!process.env.VERCEL;

/** The website address used in emailed links: SITE_URL, else the request's own origin. */
function siteUrl(req) {
  const fixed = String(process.env.SITE_URL || '').trim().replace(/\/+$/, '');
  if (fixed) return fixed.startsWith('http') ? fixed : `https://${fixed}`;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:5180').split(',')[0].trim();
  return `${isHttps(req) ? 'https' : 'http'}://${host}`;
}

/* ------------------------------------------------------------------ */
/* users and sessions                                                   */
/* ------------------------------------------------------------------ */
/** The user as the website expects it (same shape as before). */
const publicUser = (u) =>
  u && {
    id: u.id,
    email: u.email,
    user_metadata: u.raw_user_meta_data || {},
    email_confirmed_at: u.email_confirmed_at,
    created_at: u.created_at,
  };

const findUserByEmail = (email) => one('select * from auth.users where email = $1', [cleanEmail(email)]);
const findUser = (id) => one('select * from auth.users where id = $1', [id]);

async function sessionUser(req, kind) {
  const cookies = parseCookies(req.headers.cookie);
  const id = await readSession(cookies[COOKIE[kind]], kind);
  if (!id || !UUID_RE.test(id)) return null;
  return findUser(id);
}

async function loginCookie(req, user, kind) {
  return sessionCookie(COOKIE[kind], await signSession(user.id, kind), isHttps(req));
}

/** Slows down password guessing: at most 10 failed sign-ins per email per 15 minutes. */
async function checkLoginRate(email) {
  const row = await one("select count(*)::int as n from auth.login_attempts where email = $1 and at > now() - interval '15 minutes'", [email]);
  if (row.n >= 10) fail(429, 'Too many attempts. Please wait a few minutes and try again.');
}
async function recordFailedLogin(email) {
  await query('insert into auth.login_attempts (email) values ($1)', [email]);
  await query("delete from auth.login_attempts where at < now() - interval '1 day'");
}

/** Checks email + password; returns the user or throws. */
async function verifyLogin(emailIn, password) {
  const email = cleanEmail(emailIn);
  if (!email || !password) fail(400, 'Please enter your email and password.');
  await checkLoginRate(email);
  const user = await findUserByEmail(email);
  // unknown emails take as long as wrong passwords, so emails cannot be probed
  const ok = user ? await checkPassword(password, user.password_hash) : (await hashPassword(String(password)), false);
  if (!user || !ok) {
    await recordFailedLogin(email);
    fail(400, 'Invalid login credentials');
  }
  await query('delete from auth.login_attempts where email = $1', [email]);
  return user;
}

function checkNewPassword(password) {
  const p = String(password || '');
  if (p.length < 8) fail(400, 'Password should be at least 8 characters.');
  if (p.length > 200) fail(400, 'Please choose a shorter password.');
  return p;
}

/** Link in the confirmation email; keeps a safe in-site ?next= page. */
function confirmLink(req, token, next) {
  const n = String(next || '');
  const keep = n.startsWith('/') && !n.startsWith('//') && n.length < 300 ? `&next=${encodeURIComponent(n)}` : '';
  return `${siteUrl(req)}/account?welcome=1${keep}&confirm_token=${token}`;
}

async function issueToken(userId, kind) {
  const { token, hash } = newToken();
  await query('delete from auth.tokens where user_id = $1 and kind = $2', [userId, kind]);
  await query(`insert into auth.tokens (token_hash, user_id, kind, expires_at) values ($1, $2, $3, now() + $4::interval)`, [
    hash,
    userId,
    kind,
    kind === 'confirm' ? '24 hours' : '1 hour',
  ]);
  return token;
}

/** Uses up a one-time token; returns its user id or null. */
async function consumeToken(token, kind) {
  const row = await one('delete from auth.tokens where token_hash = $1 and kind = $2 returning user_id, expires_at', [hashToken(token), kind]);
  if (!row || new Date(row.expires_at) < new Date()) return null;
  return row.user_id;
}

/** First admin: created from ADMIN_EMAIL / ADMIN_PASSWORD while there is no admin yet. */
let bootstrapped = false;
async function bootstrapAdmin() {
  if (bootstrapped) return;
  const email = cleanEmail(process.env.ADMIN_EMAIL);
  const password = String(process.env.ADMIN_PASSWORD || '');
  const { n } = await one('select count(*)::int as n from public.admins');
  if (n > 0) {
    bootstrapped = true;
    return;
  }
  if (!EMAIL_RE.test(email) || password.length < 8) return;
  await tx(async (t) => {
    const [existing] = await t.query('select id from auth.users where email = $1', [email]);
    let id = existing?.id;
    if (!id) {
      const [u] = await t.query(
        'insert into auth.users (email, password_hash, email_confirmed_at) values ($1, $2, now()) returning id',
        [email, await hashPassword(password)]
      );
      id = u.id;
    }
    await t.query('insert into public.admins (user_id, email) values ($1, $2) on conflict do nothing', [id, email]);
  });
  bootstrapped = true;
}

async function requireAdmin(req) {
  const user = await sessionUser(req, 'admin');
  if (!user) fail(401, 'Your session has expired. Please sign in again.');
  const admin = await one('select email, created_at from public.admins where user_id = $1', [user.id]);
  if (!admin) fail(403, "This account doesn't have admin access.");
  return { id: user.id, email: user.email, createdAt: admin.created_at };
}

/* ------------------------------------------------------------------ */
/* public website                                                       */
/* ------------------------------------------------------------------ */
const PUBLIC = {
  track_shipment: (a) => ['select public.track_shipment($1) as result', [str(a.p_code, 60)]],
  shipment_invoice: (a) => ['select public.shipment_invoice($1) as result', [str(a.p_code, 60)]],
  get_public_settings: () => ['select public.get_public_settings() as result', []],
  submit_quote: (a) => ['select public.submit_quote($1::jsonb) as result', [JSON.stringify(a.p || {})]],
  subscribe: (a) => ['select public.subscribe($1) as result', [str(a.p_email, 200)]],
  save_delivery_instruction: (a) => [
    'select public.save_delivery_instruction($1, $2, $3) as result',
    [str(a.p_code, 60), str(a.p_instruction, 60), str(a.p_note, 600)],
  ],
};

async function publicApi(fn, body) {
  const build = PUBLIC[fn];
  if (!build) fail(404, 'Not found.');
  const [sql, params] = build(body || {});
  const result = await callAs(null, sql, params);
  if (fn === 'save_delivery_instruction' && result?.shipmentId) {
    background(notifyShipment(result.shipmentId, 'delivery_instruction'));
    delete result.shipmentId;
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* customer accounts                                                    */
/* ------------------------------------------------------------------ */
async function authApi(action, req, body) {
  const ok = (data, cookies) => ({ data, cookies });

  switch (action) {
    case 'me': {
      const user = await sessionUser(req, 'customer');
      return ok({ user: user?.email_confirmed_at ? publicUser(user) : null });
    }

    case 'signup': {
      const email = cleanEmail(body.email);
      if (!EMAIL_RE.test(email)) fail(400, 'Please enter a valid email address.');
      const password = checkNewPassword(body.password);
      const meta = { full_name: str(body.name, 120).trim(), phone: str(body.phone, 40).trim() };
      const existing = await findUserByEmail(email);
      if (existing?.email_confirmed_at) fail(400, 'User already registered');
      const autoConfirm = !smtpConfigured();
      let user;
      if (existing) {
        // signed up before but never confirmed: start over with the new details
        user = await one(
          `update auth.users set password_hash = $2, raw_user_meta_data = $3::jsonb, updated_at = now(),
             email_confirmed_at = case when $4 then now() end where id = $1 returning *`,
          [existing.id, await hashPassword(password), JSON.stringify(meta), autoConfirm]
        );
      } else {
        user = await one(
          `insert into auth.users (email, password_hash, raw_user_meta_data, email_confirmed_at)
           values ($1, $2, $3::jsonb, case when $4 then now() end) returning *`,
          [email, await hashPassword(password), JSON.stringify(meta), autoConfirm]
        );
      }
      if (autoConfirm) {
        // email is not set up yet: the account is ready straight away
        return ok({ user: publicUser(user), session: true }, [await loginCookie(req, user, 'customer')]);
      }
      const token = await issueToken(user.id, 'confirm');
      await sendAccountEmail('confirm', email, confirmLink(req, token, body.next), meta.full_name);
      return ok({ user: publicUser(user), session: false });
    }

    case 'login': {
      const user = await verifyLogin(body.email, body.password);
      if (!user.email_confirmed_at) fail(400, 'Email not confirmed');
      return ok({ user: publicUser(user) }, [await loginCookie(req, user, 'customer')]);
    }

    case 'logout':
      return ok({ ok: true }, [sessionCookie(COOKIE.customer, '', isHttps(req))]);

    case 'resend': {
      const user = await findUserByEmail(body.email);
      if (user && !user.email_confirmed_at && smtpConfigured()) {
        const token = await issueToken(user.id, 'confirm');
        await sendAccountEmail(
          'confirm',
          user.email,
          confirmLink(req, token, body.next),
          user.raw_user_meta_data?.full_name
        );
      }
      return ok({ ok: true });
    }

    case 'confirm': {
      const id = await consumeToken(body.token, 'confirm');
      if (!id) fail(400, 'This confirmation link has expired or was already used. Please sign in, or sign up again.');
      const user = await one('update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = $1 returning *', [id]);
      return ok({ user: publicUser(user) }, [await loginCookie(req, user, 'customer')]);
    }

    case 'forgot': {
      const user = await findUserByEmail(body.email);
      if (user) {
        if (!smtpConfigured()) fail(503, 'Password reset emails are not available yet. Please contact our support team.');
        const token = await issueToken(user.id, 'reset');
        await sendAccountEmail('reset', user.email, `${siteUrl(req)}/reset-password?reset_token=${token}`, user.raw_user_meta_data?.full_name);
      }
      return ok({ ok: true });
    }

    case 'recover': {
      // the reset link signs the person in, then they choose a new password
      const id = await consumeToken(body.token, 'reset');
      if (!id) fail(400, 'This reset link has expired or was already used. Please ask for a new one.');
      const user = await one('update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = $1 returning *', [id]);
      return ok({ user: publicUser(user) }, [await loginCookie(req, user, 'customer')]);
    }

    case 'update': {
      const user = await sessionUser(req, 'customer');
      if (!user) fail(401, 'Your session has expired. Please sign in again.');
      let updated = user;
      if (body.password !== undefined) {
        const password = checkNewPassword(body.password);
        updated = await one('update auth.users set password_hash = $2, updated_at = now() where id = $1 returning *', [
          user.id,
          await hashPassword(password),
        ]);
      }
      if (body.data && typeof body.data === 'object') {
        const meta = {
          ...(updated.raw_user_meta_data || {}),
          ...(body.data.full_name !== undefined ? { full_name: str(body.data.full_name, 120).trim() } : {}),
          ...(body.data.phone !== undefined ? { phone: str(body.data.phone, 40).trim() } : {}),
        };
        updated = await one('update auth.users set raw_user_meta_data = $2::jsonb, updated_at = now() where id = $1 returning *', [
          user.id,
          JSON.stringify(meta),
        ]);
      }
      return ok({ user: publicUser(updated) });
    }

    default:
      fail(404, 'Not found.');
  }
}

/* ------------------------------------------------------------------ */
/* customer wallet                                                      */
/* ------------------------------------------------------------------ */
const WALLET = {
  my_wallet: () => ['select public.my_wallet() as result', []],
  link_my_shipment: (a) => ['select public.link_my_shipment($1) as result', [str(a.p_code, 60)]],
  unlink_my_shipment: (a) => ['select public.unlink_my_shipment($1::uuid) as result', [uuid(a.p_shipment_id)]],
  request_withdrawal: (a) => [
    'select public.request_withdrawal($1::uuid, $2, $3::numeric, $4, $5) as result',
    [uuid(a.p_shipment_id), str(a.p_currency, 3), Number(a.p_amount) || 0, str(a.p_method, 80), str(a.p_details, 600)],
  ],
  cancel_my_withdrawal: (a) => ['select public.cancel_my_withdrawal($1::uuid) as result', [uuid(a.p_id)]],
};

async function walletApi(fn, req, body) {
  const build = WALLET[fn];
  if (!build) fail(404, 'Not found.');
  const user = await sessionUser(req, 'customer');
  if (!user || !user.email_confirmed_at) fail(401, 'Please sign in.');
  const [sql, params] = build(body || {});
  return callAs(user.id, sql, params);
}

/* ------------------------------------------------------------------ */
/* admin dashboard                                                      */
/* ------------------------------------------------------------------ */
// columns the dashboard may write (progress_km / progress_at are kept by the database)
const SHIPMENT_COLUMNS = {
  tracking_number: 'text',
  status: 'text',
  origin: 'text',
  destination: 'text',
  origin_lat: 'float8',
  origin_lng: 'float8',
  dest_lat: 'float8',
  dest_lng: 'float8',
  route_polyline: 'text',
  route_distance_km: 'numeric',
  freight_type: 'text',
  service: 'text',
  weight: 'text',
  dimensions: 'text',
  piece_type: 'text',
  package_description: 'text',
  estimated_delivery: 'date',
  estimated_delivery_time: 'text',
  departure_at: 'timestamptz',
  speed_kmh: 'numeric',
  sender: 'jsonb',
  receiver: 'jsonb',
  notes: 'text',
  invoice: 'jsonb',
  amount_due: 'numeric',
  clearance_note: 'text',
  clearance_visible: 'boolean',
};

const SETTINGS_COLUMNS = {
  google_maps_api_key: 'text',
  company_name: 'text',
  company_address: 'text',
  company_phone: 'text',
  company_email: 'text',
  company_website: 'text',
  currency: 'text',
  tax_rate: 'numeric',
  invoice_terms: 'text',
  auto_emails: 'boolean',
};

function pickColumns(body, columns) {
  const cols = [];
  const values = [];
  for (const [col, type] of Object.entries(columns)) {
    if (!(col in (body || {}))) continue;
    let v = body[col];
    if (type === 'jsonb') v = JSON.stringify(v ?? {});
    else if (v === '' && type !== 'text') v = null;
    cols.push([col, type]);
    values.push(v);
  }
  return { cols, values };
}

async function shipmentWithEvents(id) {
  const s = await one('select * from public.shipments where id = $1', [id]);
  if (!s) fail(404, 'Not found, or you no longer have access.');
  s.shipment_events = await query('select * from public.shipment_events where shipment_id = $1 order by date desc, created_at desc', [id]);
  return s;
}

const statusOf = async (id) => (await one('select status from public.shipments where id = $1', [id]))?.status;

/** Emails the sender and receiver when the status changed (like the old database trigger). */
async function afterStatusChange(id, before) {
  const after = await statusOf(id);
  if (after && before && after !== before) background(notifyShipment(id, 'status'));
}

async function adminApi(parts, method, req, body, url) {
  const [section, id, sub, subId] = parts;

  if (section === 'login' && method === 'POST') {
    await bootstrapAdmin();
    const user = await verifyLogin(body.email, body.password);
    const admin = await one('select created_at from public.admins where user_id = $1', [user.id]);
    if (!admin) fail(403, "This account doesn't have admin access.");
    return {
      data: { id: user.id, email: user.email, createdAt: admin.created_at },
      cookies: [await loginCookie(req, user, 'admin')],
    };
  }
  if (section === 'logout' && method === 'POST') {
    return { data: { ok: true }, cookies: [sessionCookie(COOKIE.admin, '', isHttps(req))] };
  }

  const me = await requireAdmin(req);
  const route = `${method} ${section}${id ? '/:id' : ''}${sub ? '/' + sub : ''}${subId ? '/:sid' : ''}`;
  const data = (d) => ({ data: d });

  switch (route) {
    case 'GET me':
      return data(me);

    /* ---- shipments ---- */
    case 'GET shipments':
      return data(await query('select * from public.shipments order by updated_at desc'));
    case 'GET shipments/:id':
      return data(await shipmentWithEvents(uuid(id)));
    case 'POST shipments': {
      const { cols, values } = pickColumns(body, SHIPMENT_COLUMNS);
      const row = await one(
        `insert into public.shipments (${cols.map(([c]) => c).join(', ')})
         values (${cols.map(([, t], i) => `$${i + 1}::${t}`).join(', ')}) returning id`,
        values
      );
      background(notifyShipment(row.id, 'created'));
      return data(await shipmentWithEvents(row.id));
    }
    case 'PUT shipments/:id': {
      const sid = uuid(id);
      const before = await statusOf(sid);
      if (!before) fail(404, 'Not found, or you no longer have access.');
      const { cols, values } = pickColumns(body, SHIPMENT_COLUMNS);
      if (cols.length) {
        await query(
          `update public.shipments set ${cols.map(([c, t], i) => `${c} = $${i + 2}::${t}`).join(', ')} where id = $1`,
          [sid, ...values]
        );
      }
      await afterStatusChange(sid, before);
      return data(await shipmentWithEvents(sid));
    }
    case 'DELETE shipments/:id':
      await query('delete from public.shipments where id = $1', [uuid(id)]);
      return data({ ok: true });
    case 'POST shipments/:id/events': {
      const sid = uuid(id);
      const before = await statusOf(sid);
      if (!before) fail(404, 'Not found, or you no longer have access.');
      await query(
        'insert into public.shipment_events (shipment_id, status, location, note, date) values ($1, $2, $3, $4, coalesce($5::timestamptz, now()))',
        [sid, str(body.status, 40), str(body.location, 200), str(body.note, 1000), body.date || null]
      );
      await afterStatusChange(sid, before);
      return data(await shipmentWithEvents(sid));
    }
    case 'DELETE shipments/:id/events/:sid': {
      const sid = uuid(id);
      const before = await statusOf(sid);
      await query('delete from public.shipment_events where id = $1 and shipment_id = $2', [uuid(subId), sid]);
      await afterStatusChange(sid, before);
      return data(await shipmentWithEvents(sid));
    }
    case 'GET shipments/:id/emails':
      return data(
        await query('select * from public.email_log where shipment_id = $1 order by created_at desc limit 25', [uuid(id)])
      );
    case 'POST shipments/:id/notify': {
      const type = String(body.type || '');
      if (!['reminder', 'resend', 'custom'].includes(type)) fail(400, 'Unknown email type.');
      return data(await notifyShipment(uuid(id), type, { subject: body.subject, message: body.message, to: body.to }));
    }

    /* ---- overview ---- */
    case 'GET stats': {
      const [shipments, quotes, subs] = await Promise.all([
        query('select id, tracking_number, status, origin, destination, updated_at from public.shipments order by updated_at desc'),
        query('select id, name, email, phone, origin, destination, status, created_at from public.quotes order by created_at desc'),
        one('select count(*)::int as n from public.subscribers'),
      ]);
      return data({ shipments, quotes, subscribers: subs.n });
    }

    /* ---- quotes / subscribers ---- */
    case 'GET quotes':
      return data(await query('select * from public.quotes order by created_at desc'));
    case 'PATCH quotes/:id':
      await query('update public.quotes set status = $2, updated_at = now() where id = $1', [uuid(id), str(body.status, 20)]);
      return data({ ok: true });
    case 'DELETE quotes/:id':
      await query('delete from public.quotes where id = $1', [uuid(id)]);
      return data({ ok: true });
    case 'GET subscribers':
      return data(await query('select * from public.subscribers order by created_at desc'));
    case 'DELETE subscribers/:id':
      await query('delete from public.subscribers where id = $1', [uuid(id)]);
      return data({ ok: true });

    /* ---- settings ---- */
    case 'GET settings':
      return data(await one('select * from public.settings where id = 1'));
    case 'PUT settings': {
      const { cols, values } = pickColumns(body, SETTINGS_COLUMNS);
      return data(
        await one(
          `update public.settings set ${cols.map(([c, t], i) => `${c} = $${i + 1}::${t}, `).join('')}updated_at = now() where id = 1 returning *`,
          values
        )
      );
    }

    /* ---- admins ---- */
    case 'GET admins':
      return data(await query('select user_id, email, created_at from public.admins order by created_at asc'));
    case 'POST admins': {
      const email = cleanEmail(body.email);
      if (!EMAIL_RE.test(email)) fail(400, 'Please enter a valid email address.');
      const password = String(body.password || '');
      let user = await findUserByEmail(email);
      if (!user) {
        if (password.length < 8) fail(400, 'This person has no account yet: choose a password for them (at least 8 characters).');
        user = await one('insert into auth.users (email, password_hash, email_confirmed_at) values ($1, $2, now()) returning *', [
          email,
          await hashPassword(password),
        ]);
      } else if (password) {
        fail(400, 'This person already has an account: leave the password empty, they sign in with their own password.');
      }
      await query('insert into public.admins (user_id, email) values ($1, $2) on conflict (user_id) do nothing', [user.id, email]);
      return data({ ok: true });
    }
    case 'DELETE admins/:id': {
      const uid = uuid(id);
      if (uid === me.id) fail(400, 'You cannot remove your own admin access.');
      await query('delete from public.admins where user_id = $1', [uid]);
      return data({ ok: true });
    }
    case 'POST password': {
      const user = await findUser(me.id);
      if (!(await checkPassword(body.currentPassword, user.password_hash))) fail(400, 'Your current password is incorrect.');
      const password = checkNewPassword(body.newPassword);
      await query('update auth.users set password_hash = $2, updated_at = now() where id = $1', [me.id, await hashPassword(password)]);
      return data({ ok: true });
    }

    /* ---- bring back the old Supabase data ---- */
    case 'POST import-old':
      return data(await importFromSupabase({ email: body.email, password: body.password }));

    /* ---- customers & wallet ---- */
    case 'GET customers':
      return data(await callAs(null, 'select public.admin_customers() as result'));
    case 'GET customers/:id/wallet':
      return data(await callAs(null, 'select public.admin_customer_wallet($1::uuid) as result', [uuid(id)]));
    case 'GET customers/:id/payments':
      return data(
        await query(
          `select p.*, s.tracking_number from public.customer_payments p
           join public.shipments s on s.id = p.shipment_id
           where p.user_id = $1 order by p.paid_at desc, p.created_at desc`,
          [uuid(id)]
        )
      );
    case 'POST payments': {
      const code = String(body.trackingNumber || '').replace(/\s/g, '').toUpperCase();
      const ship = await one('select id from public.shipments where tracking_number = $1', [code]);
      if (!ship) fail(400, `There is no shipment with tracking number ${code || '(empty)'}.`);
      const customer = await findUser(uuid(body.userId));
      if (!customer) fail(400, 'This customer no longer exists.');
      await query(
        `insert into public.customer_payments (user_id, shipment_id, amount, currency, method, reference, note, paid_at, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, coalesce($8::date, current_date), $9)`,
        [
          customer.id,
          ship.id,
          Math.round(Number(body.amount) * 100) / 100,
          str(body.currency || 'USD', 3).toUpperCase(),
          str(body.method, 60).trim(),
          str(body.reference, 120).trim(),
          str(body.note, 500).trim(),
          body.paidAt || null,
          me.id,
        ]
      );
      return data({ ok: true });
    }
    case 'DELETE payments/:id':
      await query('delete from public.customer_payments where id = $1', [uuid(id)]);
      return data({ ok: true });
    case 'GET withdrawals': {
      const status = url.searchParams.get('status');
      const userId = url.searchParams.get('userId');
      const where = [];
      const params = [];
      if (status) {
        params.push(status);
        where.push(`w.status = $${params.length}`);
      }
      if (userId) {
        params.push(uuid(userId));
        where.push(`w.user_id = $${params.length}`);
      }
      return data(
        await query(
          `select w.*, s.tracking_number, s.status as shipment_status, u.email as customer_email
           from public.customer_withdrawals w
           join public.shipments s on s.id = w.shipment_id
           left join auth.users u on u.id = w.user_id
           ${where.length ? 'where ' + where.join(' and ') : ''}
           order by w.created_at desc`,
          params
        )
      );
    }
    case 'PATCH withdrawals/:id': {
      const status = String(body.status || '');
      if (!['paid', 'rejected'].includes(status)) fail(400, 'Unknown status.');
      const row = await one(
        "update public.customer_withdrawals set status = $2, admin_note = $3 where id = $1 and status = 'pending' returning id",
        [uuid(id), status, str(body.adminNote, 500).trim()]
      );
      if (!row) fail(400, 'This withdrawal has already been processed.');
      return data({ ok: true });
    }

    default:
      fail(404, 'Not found.');
  }
}

/* ------------------------------------------------------------------ */
/* entry point                                                          */
/* ------------------------------------------------------------------ */
export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  // on Vercel every /api/* address is rewritten to /api/index?__path=... (vercel.json)
  const routed = url.searchParams.get('__path');
  url.searchParams.delete('__path');
  const parts = (routed ?? url.pathname.replace(/^\/api\/?/, '')).split('/').filter(Boolean).map(decodeURIComponent);
  const method = String(req.method || 'GET').toUpperCase();

  try {
    if (method === 'OPTIONS') return send(res, 204, null);
    // forms on other websites cannot send this header, so they cannot act for a signed-in user
    if (method !== 'GET' && req.headers['x-requested-with'] !== 'wbx') fail(403, 'Forbidden.');
    const body = method === 'GET' ? {} : await readBody(req);
    const [area, ...rest] = parts;

    let out;
    if (area === 'health') out = { data: { ok: true, email: smtpConfigured() } };
    else if (area === 'public' && method === 'POST') out = { data: await publicApi(rest[0], body) };
    else if (area === 'auth') out = await authApi(rest[0], req, body);
    else if (area === 'rpc' && method === 'POST') out = { data: await walletApi(rest[0], req, body) };
    else if (area === 'admin') out = await adminApi(rest, method, req, body, url);
    else fail(404, 'Not found.');

    return send(res, 200, out.data, out.cookies || []);
  } catch (err) {
    // database errors keep their code (23505, 23514, ...) so the pages can explain them
    const pgCode = typeof err?.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code) ? err.code : undefined;
    let status = err instanceof HttpError || err?.status ? err.status || 500 : pgCode ? 400 : 500;
    if (pgCode === '42501') status = 401;
    if (status >= 500) console.error('[api]', req.method, req.url, err);
    const message =
      status >= 500 && !err?.status ? 'Something went wrong on our side. Please try again.' : String(err?.message || 'Something went wrong.');
    return send(res, status, { error: message, code: pgCode });
  }
}
