/*
 * One-time copy of the old Supabase data into the new database, from the
 * command line. (Easier: Admin → Settings → "Bring back data from the old
 * system", which does the same on the live site.)
 *
 * PowerShell:
 *   $env:DATABASE_URL="postgres://..."   # Vercel → Storage → Neon (leave out for the local dev database)
 *   $env:OLD_ADMIN_EMAIL="you@example.com"; $env:OLD_ADMIN_PASSWORD="..."
 *   node tools/import-from-supabase.mjs
 */
import { importFromSupabase } from '../server/importSupabase.js';

const result = await importFromSupabase({ email: process.env.OLD_ADMIN_EMAIL, password: process.env.OLD_ADMIN_PASSWORD });
console.log(JSON.stringify(result, null, 2));
process.exit(0);
