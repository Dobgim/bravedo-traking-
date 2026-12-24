/*
 * Local API server for development: `npm run dev` starts it next to Vite,
 * which forwards /api/* here (vite.config.js). Without DATABASE_URL the data
 * is kept in ./.data/pglite.
 *
 * Settings come from .env (optional), e.g. DATABASE_URL, AUTH_SECRET,
 * ADMIN_EMAIL, ADMIN_PASSWORD, SMTP_*.
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';

// minimal .env loader (no extra dependency)
for (const file of ['.env.local', '.env']) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

const { default: handler } = await import('./api.js');
const port = Number(process.env.API_PORT || 8787);

createServer((req, res) => handler(req, res)).listen(port, () => {
  console.log(`[api] http://localhost:${port}  (database: ${process.env.DATABASE_URL || process.env.POSTGRES_URL ? 'postgres' : 'local ./.data/pglite'})`);
});
