/*
 * The whole database schema (PostgreSQL). Applied automatically by db.js the
 * first time the API starts against a database, and again whenever
 * SCHEMA_VERSION goes up. Every statement is safe to run more than once.
 *
 * This is the final state of the old Supabase migrations
 * (supabase/migrations/*), without the Supabase-only parts (row-level
 * security roles, pg_net, Edge Function triggers). Access control now lives in
 * the Node API (server/api.js): the browser never talks to the database.
 *
 * auth.users / auth.uid() keep their Supabase names so the shipment and wallet
 * functions read the same as before. auth.uid() is the signed-in user the API
 * sets for one transaction (set_config('app.user_id', ..., true)).
 */
export const SCHEMA_VERSION = 1;

export const SCHEMA = String.raw`
create schema if not exists auth;

/* ------------------------------------------------------------------ */
/* Users (customers and admins) and sign-in tokens                     */
/* ------------------------------------------------------------------ */
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  password_hash text not null,
  raw_user_meta_data jsonb not null default '{}'::jsonb,   -- full_name, phone
  email_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- one-time links: email confirmation and password reset (only the hash is stored)
create table if not exists auth.tokens (
  token_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('confirm', 'reset')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists tokens_user_idx on auth.tokens (user_id, kind);

-- failed sign-ins, to slow down password guessing
create table if not exists auth.login_attempts (
  email text not null,
  at timestamptz not null default now()
);
create index if not exists login_attempts_idx on auth.login_attempts (email, at desc);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.user_id', true), '')::uuid;
$$;

/* ------------------------------------------------------------------ */
/* Admins                                                              */
/* ------------------------------------------------------------------ */
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean
language sql
stable
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

/* ------------------------------------------------------------------ */
/* Settings (single row)                                               */
/* ------------------------------------------------------------------ */
create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  google_maps_api_key text not null default '',
  company_name text not null default 'WorldBridgeXpress Logistics & Freight',
  company_address text not null default '',
  company_phone text not null default '+1 (904) 567-6548',
  company_email text not null default 'support@worldbridgexpress.com',
  company_website text not null default 'https://worldbridgexpress.com',
  currency text not null default 'USD',
  tax_rate numeric not null default 0 check (tax_rate between 0 and 100),
  invoice_terms text not null default '',
  auto_emails boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;

/* ------------------------------------------------------------------ */
/* Shipments                                                           */
/* ------------------------------------------------------------------ */
create sequence if not exists public.invoice_seq start 1001;

create table if not exists public.shipments (
  id uuid primary key default gen_random_uuid(),
  tracking_number text not null unique check (tracking_number ~ '^[A-Z0-9-]{4,40}$'),
  invoice_number text not null unique
    default ('INV-' || to_char(now(), 'YYYY') || '-' || nextval('public.invoice_seq')),
  status text not null default 'Label Created'
    constraint shipments_status_check
    check (status in ('Label Created', 'Facility Received', 'Delayed', 'In Transit', 'Out for Delivery', 'Delivered', 'On Hold', 'Cancelled')),
  origin text not null check (length(origin) between 1 and 160),
  destination text not null check (length(destination) between 1 and 160),
  origin_lat double precision,
  origin_lng double precision,
  dest_lat double precision,
  dest_lng double precision,
  route_polyline text,
  route_distance_km numeric check (route_distance_km >= 0),
  freight_type text not null default 'Truck Freight',
  service text not null default '',
  weight text not null default '',
  dimensions text not null default '',
  piece_type text not null default '',
  package_description text not null default '',
  estimated_delivery date,
  estimated_delivery_time text not null default '',
  departure_at timestamptz,
  speed_kmh numeric not null default 60 check (speed_kmh > 0 and speed_kmh <= 1200),
  progress_km numeric not null default 0,
  progress_at timestamptz not null default now(),
  sender jsonb not null default '{}'::jsonb,
  receiver jsonb not null default '{}'::jsonb,
  notes text not null default '',
  invoice jsonb not null default '{}'::jsonb,
  amount_due numeric(12, 2) constraint shipments_amount_due_check check (amount_due is null or amount_due >= 0),
  clearance_note text not null default '' constraint shipments_clearance_note_check check (length(clearance_note) <= 1000),
  clearance_visible boolean not null default false,
  delivery_instruction text not null default '' constraint shipments_delivery_instruction_check check (
    delivery_instruction in ('', 'Leave at door', 'Hand it to me', 'Leave with a neighbor', 'Leave at reception', 'Other')
  ),
  delivery_instruction_note text not null default '' constraint shipments_delivery_instruction_note_check check (
    length(delivery_instruction_note) <= 500 and (delivery_instruction_note = '' or delivery_instruction = 'Other')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shipments_updated_at_idx on public.shipments (updated_at desc);

create table if not exists public.shipment_events (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments (id) on delete cascade,
  date timestamptz not null default now(),
  status text not null
    constraint shipment_events_status_check
    check (status in ('Label Created', 'Facility Received', 'Delayed', 'In Transit', 'Out for Delivery', 'Delivered', 'On Hold', 'Cancelled')),
  location text not null default '',
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists shipment_events_shipment_idx on public.shipment_events (shipment_id, date desc);

-- delivery photos (kept so data imported from the old database stays complete)
create table if not exists public.event_photos (
  event_id uuid primary key references public.shipment_events (id) on delete cascade,
  data text not null check (data like 'data:image/%' and length(data) <= 4000000),
  created_at timestamptz not null default now()
);

-- Distance covered at a moment in time. Only "In Transit" and "Out for Delivery" move.
create or replace function public.covered_km(
  p_progress_km numeric, p_progress_at timestamptz, p_speed numeric, p_status text, p_total numeric,
  p_at timestamptz default now()
)
returns numeric
language sql
stable
as $$
  select case when p_total is null then v else least(v, p_total) end
  from (
    select p_progress_km
      + case when p_status in ('In Transit', 'Out for Delivery')
          then p_speed * greatest(0, extract(epoch from (p_at - p_progress_at))) / 3600.0
          else 0 end as v
  ) x;
$$;

-- WBX-<year>-<7 chars>; the alphabet leaves out look-alikes (0/O, 1/I/L)
create or replace function public.new_tracking_number()
returns text
language plpgsql
volatile
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := 'WBX-' || extract(year from now())::int || '-';
    for i in 1..7 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.shipments where tracking_number = code);
  end loop;
  return code;
end;
$$;

-- Old status names from an outdated dashboard are translated, not rejected.
create or replace function public.status_alias()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'Pending' then
    new.status := 'Label Created';
  elsif new.status = 'Picked Up' then
    new.status := 'Facility Received';
  end if;
  return new;
end;
$$;
drop trigger if exists a_status_alias on public.shipments;
create trigger a_status_alias before insert or update of status on public.shipments
  for each row execute function public.status_alias();
drop trigger if exists a_status_alias on public.shipment_events;
create trigger a_status_alias before insert or update of status on public.shipment_events
  for each row execute function public.status_alias();

-- Keeps the movement checkpoint honest: whenever the status (or speed)
-- changes, the distance covered so far is frozen into progress_km.
create or replace function public.shipments_before_write()
returns trigger
language plpgsql
as $$
begin
  new.tracking_number := upper(regexp_replace(coalesce(new.tracking_number, ''), '\s', '', 'g'));

  if tg_op = 'INSERT' then
    if new.tracking_number = '' then
      new.tracking_number := public.new_tracking_number();
    end if;
    new.progress_km := case when new.status = 'Delivered' then coalesce(new.route_distance_km, 0) else 0 end;
    new.progress_at := coalesce(new.departure_at, now());
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  new.progress_km := old.progress_km;
  new.progress_at := old.progress_at;
  new.created_at := old.created_at;
  new.invoice_number := old.invoice_number;
  new.updated_at := now();

  if (new.origin_lat, new.origin_lng, new.dest_lat, new.dest_lng)
     is distinct from (old.origin_lat, old.origin_lng, old.dest_lat, old.dest_lng) then
    new.progress_km := 0;
    new.progress_at := coalesce(new.departure_at, now());
  elsif new.status is distinct from old.status or new.speed_kmh is distinct from old.speed_kmh then
    new.progress_km := public.covered_km(old.progress_km, old.progress_at, old.speed_kmh, old.status,
                                         coalesce(new.route_distance_km, old.route_distance_km));
    new.progress_at := greatest(now(), old.progress_at);
  elsif new.departure_at is distinct from old.departure_at and old.progress_km = 0 then
    new.progress_at := coalesce(new.departure_at, now());
  end if;

  if new.status = 'Delivered' and new.route_distance_km is not null then
    new.progress_km := new.route_distance_km;
  end if;
  return new;
end;
$$;
drop trigger if exists shipments_before_write on public.shipments;
create trigger shipments_before_write
  before insert or update on public.shipments
  for each row execute function public.shipments_before_write();

-- History entries for creation and for status changes made in the edit form.
create or replace function public.shipments_after_write()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.shipment_events (shipment_id, date, status, location, note)
    values (new.id, now(), new.status, new.origin, 'Shipment created');
  elsif new.status is distinct from old.status and pg_trigger_depth() = 1 then
    -- depth 1 = changed directly by an admin (not by posting a tracking update)
    insert into public.shipment_events (shipment_id, date, status, location, note)
    values (new.id, now(), new.status, '', 'Status updated to ' || new.status);
  end if;
  return null;
end;
$$;
drop trigger if exists shipments_after_write on public.shipments;
create trigger shipments_after_write
  after insert or update on public.shipments
  for each row execute function public.shipments_after_write();

-- A shipment's status always follows its most recent tracking update.
create or replace function public.events_sync_status()
returns trigger
language plpgsql
as $$
declare
  sid uuid := coalesce(new.shipment_id, old.shipment_id);
  latest text;
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return null;
  end if;
  select status into latest
  from public.shipment_events
  where shipment_id = sid
  order by date desc, created_at desc
  limit 1;
  if latest is not null then
    update public.shipments set status = latest where id = sid and status is distinct from latest;
  end if;
  return null;
end;
$$;
drop trigger if exists events_sync_status on public.shipment_events;
create trigger events_sync_status
  after insert or update or delete on public.shipment_events
  for each row execute function public.events_sync_status();

/* ------------------------------------------------------------------ */
/* Quotes, subscribers, email log                                      */
/* ------------------------------------------------------------------ */
create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  email text not null check (length(email) <= 160 and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  phone text not null check (length(phone) between 1 and 40),
  dimensions text not null default '',
  freight_type text not null default '',
  incoterms text not null default '',
  origin text not null default '',
  destination text not null default '',
  service text not null default '',
  status text not null default 'new' check (status in ('new', 'contacted', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  created_at timestamptz not null default now()
);

create table if not exists public.email_log (
  id bigint generated always as identity primary key,
  shipment_id uuid references public.shipments (id) on delete cascade,
  recipient text not null,
  subject text not null default '',
  kind text not null default '',
  ok boolean not null default false,
  error text not null default '',
  message text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists email_log_shipment_idx on public.email_log (shipment_id, created_at desc);

/* ------------------------------------------------------------------ */
/* Public website functions                                            */
/* ------------------------------------------------------------------ */
create or replace function public.track_shipment(p_code text)
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'trackingNumber', s.tracking_number,
    'invoiceNumber', s.invoice_number,
    'status', s.status,
    'origin', s.origin,
    'destination', s.destination,
    'originLat', s.origin_lat,
    'originLng', s.origin_lng,
    'destLat', s.dest_lat,
    'destLng', s.dest_lng,
    'routePolyline', s.route_polyline,
    'routeDistanceKm', s.route_distance_km,
    'speedKmh', s.speed_kmh,
    'progressKm', s.progress_km,
    'progressAt', s.progress_at,
    'freightType', s.freight_type,
    'service', s.service,
    'weight', s.weight,
    'dimensions', s.dimensions,
    'pieceType', s.piece_type,
    'packageDescription', s.package_description,
    'amountDue', case when s.clearance_visible then s.amount_due end,
    'clearanceNote', case when s.clearance_visible then s.clearance_note else '' end,
    'currency', coalesce(nullif(s.invoice ->> 'currency', ''), 'USD'),
    'deliveryInstruction', s.delivery_instruction,
    'deliveryInstructionNote', s.delivery_instruction_note,
    'estimatedDelivery', s.estimated_delivery,
    'estimatedDeliveryTime', s.estimated_delivery_time,
    'departureAt', s.departure_at,
    'sender', jsonb_build_object('name', coalesce(s.sender ->> 'name', ''), 'address', coalesce(s.sender ->> 'address', ''),
                               'phone', coalesce(s.sender ->> 'phone', ''), 'email', coalesce(s.sender ->> 'email', '')),
    'receiver', jsonb_build_object('name', coalesce(s.receiver ->> 'name', ''), 'address', coalesce(s.receiver ->> 'address', ''),
                                 'phone', coalesce(s.receiver ->> 'phone', ''), 'email', coalesce(s.receiver ->> 'email', '')),
    'receiverName', coalesce(s.receiver ->> 'name', ''),
    'createdAt', s.created_at,
    'updatedAt', s.updated_at,
    'serverNow', now(),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'date', e.date, 'status', e.status, 'location', e.location, 'note', e.note,
                                          'hasPhoto', exists (select 1 from public.event_photos p where p.event_id = e.id))
                       order by e.date desc, e.created_at desc)
      from public.shipment_events e where e.shipment_id = s.id
    ), '[]'::jsonb)
  )
  from public.shipments s
  where s.tracking_number = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
$$;

create or replace function public.shipment_invoice(p_code text)
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'invoiceNumber', s.invoice_number,
    'currency', coalesce(nullif(s.invoice ->> 'currency', ''), st.currency, 'USD'),
    'items', coalesce(s.invoice -> 'items', '[]'::jsonb),
    'taxRate', coalesce(s.invoice -> 'taxRate', '0'::jsonb),
    'discount', coalesce(s.invoice -> 'discount', '0'::jsonb),
    'amountPaid', coalesce(s.invoice -> 'amountPaid', '0'::jsonb),
    'paymentMethod', coalesce(s.invoice ->> 'paymentMethod', ''),
    'dueDate', s.invoice ->> 'dueDate',
    'notes', coalesce(s.invoice ->> 'notes', ''),
    'terms', coalesce(st.invoice_terms, '')
  )
  from public.shipments s
  left join public.settings st on st.id = 1
  where s.tracking_number = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
$$;

create or replace function public.get_public_settings()
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'googleMapsApiKey', google_maps_api_key,
    'companyName', company_name,
    'companyPhone', company_phone,
    'companyEmail', company_email,
    'companyAddress', company_address,
    'companyWebsite', company_website,
    'invoiceTerms', invoice_terms
  )
  from public.settings where id = 1;
$$;

create or replace function public.submit_quote(p jsonb)
returns boolean
language plpgsql
as $$
declare
  v_name text := left(btrim(coalesce(p ->> 'name', '')), 120);
  v_email text := lower(left(btrim(coalesce(p ->> 'email', '')), 160));
  v_phone text := left(btrim(coalesce(p ->> 'phone', '')), 40);
begin
  if v_name = '' or v_email = '' or v_phone = '' then
    raise exception 'Please fill in your name, email and phone number.' using errcode = '22023';
  end if;
  if v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Please enter a valid email address.' using errcode = '22023';
  end if;
  if (select count(*) from public.quotes where email = v_email and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'You have sent several requests already. Our team will be in touch shortly.' using errcode = '22023';
  end if;
  insert into public.quotes (name, email, phone, dimensions, freight_type, incoterms, origin, destination, service)
  values (
    v_name, v_email, v_phone,
    left(btrim(coalesce(p ->> 'dimensions', '')), 80),
    left(btrim(coalesce(p ->> 'freightType', '')), 60),
    left(btrim(coalesce(p ->> 'incoterms', '')), 20),
    left(btrim(coalesce(p ->> 'origin', '')), 160),
    left(btrim(coalesce(p ->> 'destination', '')), 160),
    left(btrim(coalesce(p ->> 'service', '')), 60)
  );
  return true;
end;
$$;

create or replace function public.subscribe(p_email text)
returns text
language plpgsql
as $$
declare
  v_email text := lower(left(btrim(coalesce(p_email, '')), 160));
begin
  if v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Please enter a valid email address.' using errcode = '22023';
  end if;
  insert into public.subscribers (email) values (v_email) on conflict (email) do nothing;
  return case when found then 'subscribed' else 'exists' end;
end;
$$;

create or replace function public.save_delivery_instruction(p_code text, p_instruction text, p_note text default '')
returns jsonb
language plpgsql
as $$
declare
  v_instruction text := btrim(coalesce(p_instruction, ''));
  v_note text := btrim(coalesce(p_note, ''));
  v_id uuid;
  v_status text;
  v_updated_at timestamptz;
begin
  if v_instruction not in ('Leave at door', 'Hand it to me', 'Leave with a neighbor', 'Leave at reception', 'Other') then
    return jsonb_build_object('error', 'invalid_instruction');
  end if;
  if length(v_note) > 500 or (v_instruction = 'Other' and v_note = '') then
    return jsonb_build_object('error', 'invalid_note');
  end if;
  select id, status into v_id, v_status
  from public.shipments
  where tracking_number = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  if v_id is null then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_status in ('Delivered', 'Cancelled') then
    return jsonb_build_object('error', 'shipment_closed');
  end if;
  update public.shipments
  set delivery_instruction = v_instruction,
      delivery_instruction_note = case when v_instruction = 'Other' then v_note else '' end
  where id = v_id and status not in ('Delivered', 'Cancelled')
  returning updated_at into v_updated_at;
  if not found then
    return jsonb_build_object('error', 'shipment_closed');
  end if;
  return jsonb_build_object(
    'shipmentId', v_id,
    'deliveryInstruction', v_instruction,
    'deliveryInstructionNote', case when v_instruction = 'Other' then v_note else '' end,
    'updatedAt', v_updated_at
  );
end;
$$;

/* ------------------------------------------------------------------ */
/* Customer wallet                                                     */
/* ------------------------------------------------------------------ */
create table if not exists public.customer_shipments (
  user_id uuid not null references auth.users (id) on delete cascade,
  shipment_id uuid not null references public.shipments (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, shipment_id)
);
create index if not exists customer_shipments_shipment_idx on public.customer_shipments (shipment_id);

create table if not exists public.customer_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  shipment_id uuid not null references public.shipments (id) on delete restrict,
  amount numeric(12, 2) not null check (amount > 0 and amount < 10000000),
  currency text not null default 'USD'
    constraint customer_payments_currency_check check (currency ~ '^[A-Z]{3}$' and currency not in ('XOF', 'XAF')),
  method text not null default '' check (length(method) <= 60),
  reference text not null default '' check (length(reference) <= 120),
  note text not null default '' check (length(note) <= 500),
  paid_at date not null default current_date,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists customer_payments_user_idx on public.customer_payments (user_id, paid_at desc);
create index if not exists customer_payments_shipment_idx on public.customer_payments (shipment_id);

create table if not exists public.customer_withdrawals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  shipment_id uuid not null references public.shipments (id) on delete restrict,
  amount numeric(12, 2) not null check (amount > 0),
  currency text not null default 'USD'
    constraint customer_withdrawals_currency_check check (currency ~ '^[A-Z]{3}$' and currency not in ('XOF', 'XAF')),
  method text not null check (length(method) between 1 and 60),
  details text not null check (length(details) between 1 and 500),
  status text not null default 'pending' check (status in ('pending', 'paid', 'rejected')),
  admin_note text not null default '' check (length(admin_note) <= 500),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists customer_withdrawals_user_idx on public.customer_withdrawals (user_id, created_at desc);
create index if not exists customer_withdrawals_status_idx on public.customer_withdrawals (status, created_at);

-- recording a payment also saves the shipment to the customer's account
create or replace function public.customer_payments_after_insert()
returns trigger
language plpgsql
as $$
begin
  insert into public.customer_shipments (user_id, shipment_id)
  values (new.user_id, new.shipment_id)
  on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists customer_payments_after_insert on public.customer_payments;
create trigger customer_payments_after_insert
  after insert on public.customer_payments
  for each row execute function public.customer_payments_after_insert();

-- only status and admin note change after a request is made; processed requests are final
create or replace function public.customer_withdrawals_before_update()
returns trigger
language plpgsql
as $$
begin
  if old.status <> 'pending' and new.status <> old.status then
    raise exception 'This withdrawal has already been processed.' using errcode = '22023';
  end if;
  new.user_id := old.user_id;
  new.shipment_id := old.shipment_id;
  new.amount := old.amount;
  new.currency := old.currency;
  new.method := old.method;
  new.details := old.details;
  new.created_at := old.created_at;
  if new.status <> old.status then
    new.processed_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists customer_withdrawals_before_update on public.customer_withdrawals;
create trigger customer_withdrawals_before_update
  before update on public.customer_withdrawals
  for each row execute function public.customer_withdrawals_before_update();

-- balances per shipment and currency for one customer
drop function if exists public.customer_balances(uuid);
create function public.customer_balances(p_user uuid)
returns table (shipment_id uuid, currency text, paid numeric, withdrawn numeric, pending numeric, available numeric, delivered boolean)
language sql
stable
as $$
  with keys as (
    select p.shipment_id, p.currency from public.customer_payments p where p.user_id = p_user
    union
    select w.shipment_id, w.currency from public.customer_withdrawals w where w.user_id = p_user
  ),
  sums as (
    select
      k.shipment_id,
      k.currency,
      coalesce((select sum(amount) from public.customer_payments p
                where p.user_id = p_user and p.shipment_id = k.shipment_id and p.currency = k.currency), 0) as paid,
      coalesce((select sum(amount) from public.customer_withdrawals w
                where w.user_id = p_user and w.shipment_id = k.shipment_id and w.currency = k.currency and w.status = 'paid'), 0) as withdrawn,
      coalesce((select sum(amount) from public.customer_withdrawals w
                where w.user_id = p_user and w.shipment_id = k.shipment_id and w.currency = k.currency and w.status = 'pending'), 0) as pending
    from keys k
  )
  select s.shipment_id, s.currency, s.paid, s.withdrawn, s.pending,
    case when sh.status = 'Delivered' then greatest(s.paid - s.withdrawn - s.pending, 0) else 0 end,
    sh.status = 'Delivered'
  from sums s
  join public.shipments sh on sh.id = s.shipment_id;
$$;

create or replace function public.wallet_shipment_json(p_user uuid, p_shipment uuid)
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'id', sh.id,
    'trackingNumber', sh.tracking_number,
    'status', sh.status,
    'origin', sh.origin,
    'destination', sh.destination,
    'estimatedDelivery', sh.estimated_delivery,
    'updatedAt', sh.updated_at,
    'delivered', sh.status = 'Delivered',
    'balances', coalesce((
      select jsonb_agg(jsonb_build_object('currency', b.currency, 'paid', b.paid, 'withdrawn', b.withdrawn,
                                          'pending', b.pending, 'available', b.available) order by b.currency)
      from public.customer_balances(p_user) b
      where b.shipment_id = sh.id
    ), '[]'::jsonb)
  )
  from public.shipments sh
  where sh.id = p_shipment;
$$;

create or replace function public.my_wallet()
returns jsonb
language plpgsql
stable
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Please sign in.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'shipments', coalesce((
      select jsonb_agg(public.wallet_shipment_json(v_uid, ids.shipment_id) order by sh.updated_at desc)
      from (
        select cs.shipment_id from public.customer_shipments cs where cs.user_id = v_uid
        union
        select cp.shipment_id from public.customer_payments cp where cp.user_id = v_uid
      ) ids
      join public.shipments sh on sh.id = ids.shipment_id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'trackingNumber', sh.tracking_number, 'amount', p.amount,
        'currency', p.currency, 'method', p.method, 'reference', p.reference, 'note', p.note, 'paidAt', p.paid_at)
        order by p.paid_at desc, p.created_at desc)
      from public.customer_payments p
      join public.shipments sh on sh.id = p.shipment_id
      where p.user_id = v_uid
    ), '[]'::jsonb),
    'withdrawals', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'trackingNumber', sh.tracking_number, 'amount', w.amount,
        'currency', w.currency, 'method', w.method, 'status', w.status, 'adminNote', w.admin_note,
        'createdAt', w.created_at, 'processedAt', w.processed_at)
        order by w.created_at desc)
      from public.customer_withdrawals w
      join public.shipments sh on sh.id = w.shipment_id
      where w.user_id = v_uid
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.link_my_shipment(p_code text)
returns jsonb
language plpgsql
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Please sign in.' using errcode = '42501';
  end if;
  select id into v_id from public.shipments
  where tracking_number = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  if v_id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if (select count(*) from public.customer_shipments where user_id = v_uid) >= 200 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  insert into public.customer_shipments (user_id, shipment_id) values (v_uid, v_id) on conflict do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.unlink_my_shipment(p_shipment_id uuid)
returns jsonb
language plpgsql
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Please sign in.' using errcode = '42501';
  end if;
  if exists (select 1 from public.customer_payments where user_id = v_uid and shipment_id = p_shipment_id) then
    return jsonb_build_object('ok', false, 'error', 'has_payments');
  end if;
  delete from public.customer_shipments where user_id = v_uid and shipment_id = p_shipment_id;
  return jsonb_build_object('ok', true);
end;
$$;

drop function if exists public.request_withdrawal(uuid, numeric, text, text);
create or replace function public.request_withdrawal(
  p_shipment_id uuid, p_currency text, p_amount numeric, p_method text, p_details text
)
returns jsonb
language plpgsql
as $$
declare
  v_uid uuid := auth.uid();
  v_currency text := upper(btrim(coalesce(p_currency, '')));
  v_amount numeric := round(coalesce(p_amount, 0), 2);
  v_method text := btrim(coalesce(p_method, ''));
  v_details text := btrim(coalesce(p_details, ''));
  b record;
begin
  if v_uid is null then
    raise exception 'Please sign in.' using errcode = '42501';
  end if;
  -- one request at a time per customer, so two clicks cannot withdraw twice
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 42));
  select * into b from public.customer_balances(v_uid)
  where shipment_id = p_shipment_id and currency = v_currency;
  if not found or b.paid <= 0 then
    return jsonb_build_object('ok', false, 'error', 'no_payments');
  end if;
  if not b.delivered then
    return jsonb_build_object('ok', false, 'error', 'not_delivered');
  end if;
  if v_amount <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_amount');
  end if;
  if v_amount > b.available then
    return jsonb_build_object('ok', false, 'error', 'insufficient', 'available', b.available);
  end if;
  if length(v_method) not between 1 and 60 or length(v_details) not between 1 and 500 then
    return jsonb_build_object('ok', false, 'error', 'invalid_details');
  end if;
  insert into public.customer_withdrawals (user_id, shipment_id, currency, amount, method, details)
  values (v_uid, p_shipment_id, v_currency, v_amount, v_method, v_details);
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.cancel_my_withdrawal(p_id uuid)
returns jsonb
language plpgsql
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Please sign in.' using errcode = '42501';
  end if;
  delete from public.customer_withdrawals where id = p_id and user_id = v_uid and status = 'pending';
  return jsonb_build_object('ok', found);
end;
$$;

-- registered customers (not admins) with totals per currency
create or replace function public.admin_customers()
returns jsonb
language plpgsql
stable
as $$
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', u.id,
      'email', u.email,
      'name', coalesce(u.raw_user_meta_data ->> 'full_name', ''),
      'phone', coalesce(u.raw_user_meta_data ->> 'phone', ''),
      'createdAt', u.created_at,
      'confirmed', u.email_confirmed_at is not null,
      'shipments', (select count(*) from public.customer_shipments cs where cs.user_id = u.id),
      'paid', coalesce((
        select jsonb_object_agg(t.currency, t.total) from (
          select p.currency, sum(p.amount) as total from public.customer_payments p
          where p.user_id = u.id group by p.currency
        ) t
      ), '{}'::jsonb),
      'withdrawn', coalesce((
        select jsonb_object_agg(t.currency, t.total) from (
          select w.currency, sum(w.amount) as total from public.customer_withdrawals w
          where w.user_id = u.id and w.status = 'paid' group by w.currency
        ) t
      ), '{}'::jsonb),
      'pendingRequests', (select count(*) from public.customer_withdrawals w where w.user_id = u.id and w.status = 'pending')
    ) order by u.created_at desc)
    from auth.users u
    where not exists (select 1 from public.admins a where a.user_id = u.id)
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_customer_wallet(p_user uuid)
returns jsonb
language plpgsql
stable
as $$
begin
  return coalesce((
    select jsonb_agg(public.wallet_shipment_json(p_user, ids.shipment_id) order by sh.updated_at desc)
    from (
      select cs.shipment_id from public.customer_shipments cs where cs.user_id = p_user
      union
      select cp.shipment_id from public.customer_payments cp where cp.user_id = p_user
    ) ids
    join public.shipments sh on sh.id = ids.shipment_id
  ), '[]'::jsonb);
end;
$$;

/* ------------------------------------------------------------------ */
create table if not exists public.schema_meta (
  id int primary key default 1 check (id = 1),
  version int not null
);
`;
