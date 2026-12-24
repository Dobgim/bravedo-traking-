-- Customer wallet: saved shipments, payments and withdrawals.
--
-- A customer who signs up on the website can save tracking numbers to their
-- account. The admin records each payment the customer makes for a shipment;
-- the customer sees it in their account ("My account" -> Wallet). The money for
-- a shipment can only be withdrawn once that shipment's status is Delivered:
-- the customer sends a withdrawal request, and the admin marks it Paid (after
-- sending the money) or Rejected.
--
-- Security: every table has row-level security. Only admins read or change the
-- tables directly. Customers never touch them: they go through the SECURITY
-- DEFINER functions at the bottom, which only ever use auth.uid(), so a
-- customer can only see and act on their own records.

/* ------------------------------------------------------------------ */
/* Tables                                                              */
/* ------------------------------------------------------------------ */

-- tracking numbers a customer saved to their account
create table if not exists public.customer_shipments (
  user_id uuid not null references auth.users (id) on delete cascade,
  shipment_id uuid not null references public.shipments (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, shipment_id)
);
create index if not exists customer_shipments_shipment_idx on public.customer_shipments (shipment_id);

-- payments the customer made, recorded by an admin
create table if not exists public.customer_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- restrict: a shipment with money recorded against it cannot be deleted by accident
  shipment_id uuid not null references public.shipments (id) on delete restrict,
  amount numeric(12, 2) not null check (amount > 0 and amount < 10000000),
  method text not null default '' check (length(method) <= 60),
  reference text not null default '' check (length(reference) <= 120),
  note text not null default '' check (length(note) <= 500),
  paid_at date not null default current_date,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists customer_payments_user_idx on public.customer_payments (user_id, paid_at desc);
create index if not exists customer_payments_shipment_idx on public.customer_payments (shipment_id);

-- withdrawal requests from the customer
create table if not exists public.customer_withdrawals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  shipment_id uuid not null references public.shipments (id) on delete restrict,
  amount numeric(12, 2) not null check (amount > 0),
  method text not null check (length(method) between 1 and 60),
  details text not null check (length(details) between 1 and 500),
  status text not null default 'pending' check (status in ('pending', 'paid', 'rejected')),
  admin_note text not null default '' check (length(admin_note) <= 500),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists customer_withdrawals_user_idx on public.customer_withdrawals (user_id, created_at desc);
create index if not exists customer_withdrawals_status_idx on public.customer_withdrawals (status, created_at);

/* ------------------------------------------------------------------ */
/* Triggers                                                            */
/* ------------------------------------------------------------------ */

-- recording a payment also saves the shipment to the customer's account
create or replace function public.customer_payments_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public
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

-- withdrawals: only the status and admin note change after a request is made;
-- a processed request is final; processed_at is stamped automatically
create or replace function public.customer_withdrawals_before_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.status <> 'pending' and new.status <> old.status then
    raise exception 'This withdrawal has already been processed.' using errcode = '22023';
  end if;
  new.user_id := old.user_id;
  new.shipment_id := old.shipment_id;
  new.amount := old.amount;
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

/* ------------------------------------------------------------------ */
/* Row-level security: admins only                                     */
/* ------------------------------------------------------------------ */
alter table public.customer_shipments enable row level security;
alter table public.customer_payments enable row level security;
alter table public.customer_withdrawals enable row level security;

revoke all on public.customer_shipments, public.customer_payments, public.customer_withdrawals from public, anon;
grant select, insert, update, delete on public.customer_shipments, public.customer_payments, public.customer_withdrawals
  to authenticated;

drop policy if exists "admins manage customer shipments" on public.customer_shipments;
create policy "admins manage customer shipments" on public.customer_shipments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins manage customer payments" on public.customer_payments;
create policy "admins manage customer payments" on public.customer_payments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins read withdrawals" on public.customer_withdrawals;
create policy "admins read withdrawals" on public.customer_withdrawals for select to authenticated
  using (public.is_admin());
drop policy if exists "admins process withdrawals" on public.customer_withdrawals;
create policy "admins process withdrawals" on public.customer_withdrawals for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
-- no insert/delete policy for withdrawals: requests are created only by
-- request_withdrawal() below, and are kept as a permanent record

/* ------------------------------------------------------------------ */
/* Balances                                                            */
/* ------------------------------------------------------------------ */

-- per shipment for one customer: paid, withdrawn (paid out), pending, available
create or replace function public.customer_balances(p_user uuid)
returns table (
  shipment_id uuid,
  paid numeric,
  withdrawn numeric,
  pending numeric,
  available numeric,
  delivered boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with ids as (
    select cs.shipment_id from public.customer_shipments cs where cs.user_id = p_user
    union
    select cp.shipment_id from public.customer_payments cp where cp.user_id = p_user
  ),
  sums as (
    select
      i.shipment_id,
      coalesce((select sum(amount) from public.customer_payments p where p.user_id = p_user and p.shipment_id = i.shipment_id), 0) as paid,
      coalesce((select sum(amount) from public.customer_withdrawals w where w.user_id = p_user and w.shipment_id = i.shipment_id and w.status = 'paid'), 0) as withdrawn,
      coalesce((select sum(amount) from public.customer_withdrawals w where w.user_id = p_user and w.shipment_id = i.shipment_id and w.status = 'pending'), 0) as pending
    from ids i
  )
  select
    s.shipment_id,
    s.paid,
    s.withdrawn,
    s.pending,
    case when sh.status = 'Delivered' then greatest(s.paid - s.withdrawn - s.pending, 0) else 0 end,
    sh.status = 'Delivered'
  from sums s
  join public.shipments sh on sh.id = s.shipment_id;
$$;
revoke all on function public.customer_balances(uuid) from public, anon, authenticated;

/* ------------------------------------------------------------------ */
/* Customer functions (website)                                        */
/* ------------------------------------------------------------------ */

-- everything for the signed-in customer's account page
create or replace function public.my_wallet()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Please sign in.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'shipments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', sh.id,
        'trackingNumber', sh.tracking_number,
        'status', sh.status,
        'origin', sh.origin,
        'destination', sh.destination,
        'estimatedDelivery', sh.estimated_delivery,
        'updatedAt', sh.updated_at,
        'paid', b.paid,
        'withdrawn', b.withdrawn,
        'pending', b.pending,
        'available', b.available,
        'delivered', b.delivered
      ) order by sh.updated_at desc)
      from public.customer_balances(v_uid) b
      join public.shipments sh on sh.id = b.shipment_id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'trackingNumber', sh.tracking_number,
        'amount', p.amount,
        'method', p.method,
        'reference', p.reference,
        'note', p.note,
        'paidAt', p.paid_at
      ) order by p.paid_at desc, p.created_at desc)
      from public.customer_payments p
      join public.shipments sh on sh.id = p.shipment_id
      where p.user_id = v_uid
    ), '[]'::jsonb),
    'withdrawals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id,
        'trackingNumber', sh.tracking_number,
        'amount', w.amount,
        'method', w.method,
        'status', w.status,
        'adminNote', w.admin_note,
        'createdAt', w.created_at,
        'processedAt', w.processed_at
      ) order by w.created_at desc)
      from public.customer_withdrawals w
      join public.shipments sh on sh.id = w.shipment_id
      where w.user_id = v_uid
    ), '[]'::jsonb)
  );
end;
$$;

-- save a tracking number to the account
create or replace function public.link_my_shipment(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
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

-- remove a saved tracking number (not possible while money is recorded on it)
create or replace function public.unlink_my_shipment(p_shipment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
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

-- ask for money back for a delivered shipment
create or replace function public.request_withdrawal(p_shipment_id uuid, p_amount numeric, p_method text, p_details text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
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

  select * into b from public.customer_balances(v_uid) where shipment_id = p_shipment_id;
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

  insert into public.customer_withdrawals (user_id, shipment_id, amount, method, details)
  values (v_uid, p_shipment_id, v_amount, v_method, v_details);
  return jsonb_build_object('ok', true);
end;
$$;

-- cancel one of your own requests while it is still pending
create or replace function public.cancel_my_withdrawal(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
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

revoke all on function public.my_wallet(), public.link_my_shipment(text), public.unlink_my_shipment(uuid),
  public.request_withdrawal(uuid, numeric, text, text), public.cancel_my_withdrawal(uuid) from public, anon;
grant execute on function public.my_wallet(), public.link_my_shipment(text), public.unlink_my_shipment(uuid),
  public.request_withdrawal(uuid, numeric, text, text), public.cancel_my_withdrawal(uuid) to authenticated;

/* ------------------------------------------------------------------ */
/* Admin functions (dashboard)                                         */
/* ------------------------------------------------------------------ */

-- registered website customers (not admins) with their totals
create or replace function public.admin_customers()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not public.is_admin() then
    raise exception 'Only administrators can see customers.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', u.id,
      'email', u.email,
      'name', coalesce(u.raw_user_meta_data ->> 'full_name', ''),
      'phone', coalesce(u.raw_user_meta_data ->> 'phone', ''),
      'createdAt', u.created_at,
      'confirmed', u.email_confirmed_at is not null,
      'shipments', (select count(*) from public.customer_shipments cs where cs.user_id = u.id),
      'paid', coalesce((select sum(amount) from public.customer_payments p where p.user_id = u.id), 0),
      'withdrawn', coalesce((select sum(amount) from public.customer_withdrawals w where w.user_id = u.id and w.status = 'paid'), 0),
      'pendingRequests', (select count(*) from public.customer_withdrawals w where w.user_id = u.id and w.status = 'pending')
    ) order by u.created_at desc)
    from auth.users u
    where not exists (select 1 from public.admins a where a.user_id = u.id)
  ), '[]'::jsonb);
end;
$$;

-- one customer's wallet, as the customer sees it, for the dashboard
create or replace function public.admin_customer_wallet(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only administrators can see customer wallets.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', sh.id,
      'trackingNumber', sh.tracking_number,
      'status', sh.status,
      'paid', b.paid,
      'withdrawn', b.withdrawn,
      'pending', b.pending,
      'available', b.available,
      'delivered', b.delivered
    ) order by sh.updated_at desc)
    from public.customer_balances(p_user) b
    join public.shipments sh on sh.id = b.shipment_id
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_customers(), public.admin_customer_wallet(uuid) from public, anon;
grant execute on function public.admin_customers(), public.admin_customer_wallet(uuid) to authenticated;
