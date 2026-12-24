/*
 * Database access.
 *
 * Production (Vercel): PostgreSQL from DATABASE_URL (or POSTGRES_URL, which
 * Vercel's Neon integration sets). Local development without a database URL:
 * an embedded PostgreSQL (PGlite) stored in ./.data/pglite, so `npm run dev`
 * works out of the box.
 *
 * The schema (schema.js) is applied automatically on first use.
 */
import { SCHEMA, SCHEMA_VERSION } from './schema.js';

const DATABASE_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';

let backendPromise = null;

async function createBackend() {
  if (DATABASE_URL) {
    const pg = (await import('pg')).default;
    // DATE columns stay plain 'YYYY-MM-DD' strings (no time-zone shifts)
    pg.types.setTypeParser(1082, (v) => v);
    const local = /localhost|127\.0\.0\.1/.test(DATABASE_URL);
    const pool = new pg.Pool({
      connectionString: DATABASE_URL,
      ssl: local || /sslmode=disable/.test(DATABASE_URL) ? false : { rejectUnauthorized: false },
      max: process.env.VERCEL ? 3 : 10,
      idleTimeoutMillis: 10000,
    });
    return {
      kind: 'postgres',
      async query(text, params) {
        const r = await pool.query(text, params);
        return r.rows;
      },
      async exec(sql) {
        await pool.query(sql);
      },
      async transaction(fn) {
        const client = await pool.connect();
        try {
          await client.query('begin');
          const out = await fn({ query: async (t, p) => (await client.query(t, p)).rows });
          await client.query('commit');
          return out;
        } catch (err) {
          await client.query('rollback').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
    };
  }

  if (process.env.VERCEL) {
    throw Object.assign(new Error('The database is not configured. Add a Postgres database (DATABASE_URL) in Vercel.'), {
      status: 503,
    });
  }

  // local development: embedded PostgreSQL
  const { PGlite } = await import('@electric-sql/pglite');
  const { mkdirSync } = await import('node:fs');
  const dir = process.env.PGLITE_DIR || './.data/pglite';
  if (dir !== 'memory://') mkdirSync(dir, { recursive: true });
  const db = new PGlite(dir, { parsers: { 1082: (v) => v } });
  await db.waitReady;
  let queue = Promise.resolve(); // PGlite runs one transaction at a time
  const serial = (fn) => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  };
  return {
    kind: 'pglite',
    query: (text, params) => serial(async () => (await db.query(text, params)).rows),
    exec: (sql) => serial(() => db.exec(sql)),
    transaction: (fn) => serial(() => db.transaction(async (tx) => fn({ query: async (t, p) => (await tx.query(t, p)).rows }))),
  };
}

async function migrate(backend) {
  const current = await backend
    .query("select version from public.schema_meta where id = 1")
    .then((rows) => rows[0]?.version || 0)
    .catch(() => 0);
  if (current >= SCHEMA_VERSION) return;
  await backend.transaction(async (tx) => {
    // only one server instance applies the schema at a time
    await tx.query('select pg_advisory_xact_lock(727274)');
    // (an error inside a Postgres transaction would abort it, so check the table exists first)
    const [{ exists }] = await tx.query("select to_regclass('public.schema_meta') is not null as exists");
    const again = exists
      ? await tx.query('select version from public.schema_meta where id = 1').then((rows) => rows[0]?.version || 0)
      : 0;
    if (again >= SCHEMA_VERSION) return;
    if (backend.kind === 'pglite') {
      // PGlite's transaction query runs one statement per call: use exec outside
      return;
    }
    await tx.query(SCHEMA);
    await tx.query(
      'insert into public.schema_meta (id, version) values (1, $1) on conflict (id) do update set version = excluded.version',
      [SCHEMA_VERSION]
    );
  });
  if (backend.kind === 'pglite') {
    await backend.exec(SCHEMA);
    await backend.query(
      'insert into public.schema_meta (id, version) values (1, $1) on conflict (id) do update set version = excluded.version',
      [SCHEMA_VERSION]
    );
  }
}

async function backend() {
  backendPromise ??= (async () => {
    const b = await createBackend();
    await migrate(b);
    return b;
  })().catch((err) => {
    backendPromise = null;
    throw err;
  });
  return backendPromise;
}

/** Rows of a query. */
export async function query(text, params = []) {
  return (await backend()).query(text, params);
}

/** First row or null. */
export async function one(text, params = []) {
  return (await query(text, params))[0] || null;
}

/**
 * Runs fn(tx) in one transaction. With userId, auth.uid() inside the
 * database functions is that user for this transaction only.
 */
export async function tx(fn, userId = null) {
  return (await backend()).transaction(async (t) => {
    if (userId) await t.query("select set_config('app.user_id', $1, true)", [String(userId)]);
    return fn(t);
  });
}

/** Calls one database function as the given user and returns its result. */
export async function callAs(userId, sql, params = []) {
  return tx(async (t) => (await t.query(sql, params))[0]?.result ?? null, userId);
}
