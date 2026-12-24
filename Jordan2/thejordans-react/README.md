# WorldBridgeXpress — Logistics & Freight

A React rebuild of the WorldBridgeXpress website, with a live shipment-tracking map,
an admin dashboard, printable invoices and customer accounts. The backend is
our own Node.js API (`server/`, deployed as a Vercel function under `/api`)
with a PostgreSQL database (Neon on Vercel). No Supabase.

| URL | What |
|---|---|
| `/` | The website (same design, images and animations as the original) |
| `/track` | Tracking page — search a tracking number, live map, status and history |
| `/track?code=TJ-240001` | Tracking page for one shipment (invoice QR codes link here; old `/?track=` links redirect) |
| `/admin` | Admin dashboard (its own login) |
| `/api/*` | The Node.js API (`server/api.js`) |

## Run locally

```bash
npm install
npm run dev        # website + API: http://localhost:5180  and  http://localhost:5180/admin
npm run build      # production build in dist/
npm run preview
```

`npm run dev` starts the API on port 8787 next to Vite (which forwards `/api`
to it). Without `DATABASE_URL` the API uses a built-in development database in
`./.data/pglite` (ignored by git), so nothing else has to be installed. Copy
`.env.example` to `.env` and set at least `ADMIN_EMAIL` and `ADMIN_PASSWORD`
to sign in to `/admin`.

## Deploy on Vercel

Import this repository in Vercel (Root Directory: `thejordans-react`) —
`vercel.json` already sets the framework (Vite), the build, the `/admin`
rewrites and the API function (`api/[...path].js`).

1. **Database:** Project → Storage → Create Database → **Neon** (free) →
   connect it to the project. This adds `DATABASE_URL`. The tables are created
   automatically on the first request.
2. **Environment variables** (Project → Settings → Environment Variables):
   - `AUTH_SECRET` — a random string of 32+ characters
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD` — your first `/admin` login
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (and optionally
     `SMTP_FROM`) — the mailbox that sends shipment and account emails
   - `SITE_URL` — e.g. `https://worldbridgexpress.com`
   - `VITE_GOOGLE_MAPS_API_KEY` — optional, or set the key in Admin → Settings
3. **Redeploy** so the variables take effect, then sign in at `/admin`.

Check the API at `/api/health` (`{"ok":true,"email":true}` when email is set up).

**Copying the old data:** `tools/import-from-supabase.mjs` copies shipments,
tracking history, quotes, subscribers, settings and the email log from the old
Supabase project, using only the website's old admin login (see the top of the
file). Passwords cannot be copied: customers sign up again.

After the first deploy, restrict your Google Maps key (Google Cloud → APIs &
Services → Credentials) to your Vercel domain and `localhost`.

## Admin dashboard

- **Overview** — totals, shipments by status, latest shipments and quote requests.
- **Shipments** — create, edit, delete; post tracking updates; live map of the
  package; billing lines; one-click invoice.
- **Invoice** — A4, print or save as PDF, with a QR code that opens the
  shipment's live tracking.
- **Quote requests** — from the website's quote form; mark contacted/closed or
  turn one into a shipment.
- **Subscribers** — footer newsletter sign-ups, CSV export.
- **Settings** — change password, Google Maps API key, company and invoice
  details, administrators.

Adding another admin: **Settings → Administrators** — enter their email and a
starting password (or only the email, if they already have a customer
account).

## How the moving package works

Each shipment stores a *checkpoint*: `progress_km` covered as of `progress_at`,
plus an average `speed_kmh` (defaults: road 60, rail 80, sea 30, air 750 km/h).

```
distance covered = progress_km + (status is In Transit / Out for Delivery
                                  ? speed_kmh × hours since progress_at : 0)
```

- The map recomputes this every second, so the package moves in real time at a
  real-world speed along the actual road route (truck/train) or the
  great-circle line (sea/air).
- Whenever the status or speed changes, a database trigger
  (`shipments_before_write`) freezes the distance covered into a new
  checkpoint. So **On Hold keeps the package exactly where it was**, and going
  back to In Transit continues from that point — nothing jumps.
- A departure date/time in the future keeps the package at the origin until then.
- Delivered puts it at the destination.

## Database

`server/schema.js` holds the full schema (applied automatically; bump
`SCHEMA_VERSION` after changing it). The browser never talks to the database:
every request goes through `server/api.js`, which checks the sign-in first.
Admin routes (`/api/admin/*`) need an admin session; the public website uses
only these functions (`/api/public/*`):

| Function | Purpose |
|---|---|
| `track_shipment(code)` | Tracking data (no names, phones or emails) |
| `get_public_settings()` | Map key + public contact details |
| `submit_quote(json)` | Quote form |
| `subscribe(email)` | Newsletter form |
| `shipment_invoice(code)` | Invoice charges on the tracking page |
| `save_delivery_instruction(...)` | Receiver's delivery choice (emails the company) |

Sign-in: passwords are hashed with bcrypt; sessions are signed tokens in
HttpOnly cookies (separate cookies for customers and admins), and every
non-GET request must carry the `X-Requested-With: wbx` header, which other
websites cannot send. Failed sign-ins are rate limited.

Emails (`server/email.js`): shipment created / status changed (switch in
Settings), reminders, the admin's own emails, resending failed ones, delivery
instruction notices, and account confirmation / password reset emails.

### Customer accounts and wallet

Visitors create an account with **Sign Up** in the header. In **My account**
(`/account`) they save tracking numbers and see a wallet of the payments the
company recorded for them. Money on a shipment is locked until that shipment's
status is **Delivered**; then the customer can request a withdrawal. In the
admin dashboard, **Customers** lists every account: record payments, see
balances, and mark withdrawal requests Paid or Rejected.

Database tables `customer_shipments`, `customer_payments` and
`customer_withdrawals` (admin-only through `/api/admin/*`). Customers reach
their own records only through `/api/rpc/` →
`my_wallet()`, `link_my_shipment()`, `unlink_my_shipment()`,
`request_withdrawal()` and `cancel_my_withdrawal()`, which always act on the
signed-in user; the delivery rule and the balance check are enforced there.

Payments and withdrawals can be in any currency except the CFA francs (XOF,
XAF), which the database refuses. Balances are kept per currency (euros and
dollars are never added together) and a withdrawal is paid in the currency
the customer paid in.

## Responsive layout and theme start-up

- **Theme scripts start in the original order.** `src/useLegacyScripts.js`
  holds jQuery's ready event until all 69 theme scripts have loaded, so
  Elementor initialises every widget (the Industries carousel, counters,
  accordions, scroll reveals) exactly as on the original page.
- **Elementor's lazy-loaded bundles** (`public/wp-content/plugins/elementor/assets/js/*.bundle.min.js`)
  were missing from the export; they come from the official Elementor 4.2.3
  release on WordPress.org.
- **`src/responsive.css`** (hand-written, loaded after the theme) prevents any
  sideways scrolling, keeps media inside its column, shows the Delivery
  Flexibility card text on touch screens (the photo becomes a banner instead of
  sliding away on hover), and makes the floating Track & Help button a compact
  badge on phones.
- The Industries carousel slides on its own (pauses on hover); this is applied
  by `tools/convert.mjs` so it survives regeneration.

Checked at 360, 390, 768, 820, 1024, 1440, 1680 and 1920 px wide: no
horizontal overflow and no clipped text.

## Project layout

```
index.html / admin.html      the two entry points (website, dashboard)
public/                      the theme's CSS, JS, fonts and images, unchanged
src/components/              website: header, footer, 19 home-page sections,
                             SiteForms (form wiring), TrackingModal, ShipmentMap
src/lib/                     API client, customer accounts, wallet, Google Maps
                             loader, movement maths (tracking.js)
src/admin/                   dashboard: data layer, pages, invoice
api/[...path].js             Vercel function → server/api.js
server/                      Node.js backend: api.js (routes), db.js (Postgres /
                             local PGlite), schema.js, auth.js, email.js,
                             index.js (local dev server)
tools/import-from-supabase.mjs  one-time copy of the old Supabase data
tools/convert.mjs            regenerates the website components from the
                             original static export (needs ../demo6.* locally)
tools/verify.mjs             checks the rendered site still matches the original
```
