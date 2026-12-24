-- Customer wallet: any currency (except the CFA francs XOF / XAF).
--
-- Every payment and withdrawal now has a currency (ISO 4217 code, e.g. USD,
-- EUR, GBP). Balances are kept per shipment AND per currency, so euros and
-- dollars are never added together, and a withdrawal is always in the
-- currency the customer paid in. Existing rows become USD.
-- Run after 20261224000000_customer_wallet.sql.

/* ------------------------------------------------------------------ */
/* Columns                                                             */
/* ------------------------------------------------------------------ */
alter table public.customer_payments
  add column if not exists currency text not null default 'USD';
alter table public.customer_withdrawals
  add column if not exists currency text not null default 'USD';

alter table public.customer_payments drop constraint if exists customer_payments_currency_check;
alter table public.customer_payments add constraint customer_payments_currency_check
  check (currency ~ '^[A-Z]{3}$' and currency not in ('XOF', 'XAF'));
alter table public.customer_withdrawals drop constraint if exists customer_withdrawals_currency_check;
alter table public.customer_withdrawals add constraint customer_withdrawals_currency_check
  check (currency ~ '^[A-Z]{3}$' and currency not in ('XOF', 'XAF'));

-- the currency of a request never changes after it is made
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

/* ------------------------------------------------------------------ */
/* Balances per shipment and currency                                  */
/* ------------------------------------------------------------------ */
drop function if exists public.customer_balances(uuid);
create function public.customer_balances(p_user uuid)
returns table (
  shipment_id uuid,
  currency text,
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
  select
    s.shipment_id,
    s.currency,
    s.paid,
    s.withdrawn,
    s.pending,
    case when sh.status = 'Delivered' then greatest(s.paid - s.withdrawn - s.pending, 0) else 0 end,
    sh.status = 'Delivered'
  from sums s
  join public.shipments sh on sh.id = s.shipment_id;
$$;
revoke all on function public.customer_balances(uuid) from public, anon, authenticated;

-- one shipment for one customer, with its balances (one entry per currency)
create or replace function public.wallet_shipment_json(p_user uuid, p_shipment uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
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
      select jsonb_agg(jsonb_build_object(
        'currency', b.currency,
        'paid', b.paid,
        'withdrawn', b.withdrawn,
        'pending', b.pending,
        'available', b.available
      ) order by b.currency)
      from public.customer_balances(p_user) b
      where b.shipment_id = sh.id
    ), '[]'::jsonb)
  )
  from public.shipments sh
  where sh.id = p_shipment;
$$;
revoke all on function public.wallet_shipment_json(uuid, uuid) from public, anon, authenticated;

/* ------------------------------------------------------------------ */
/* Customer functions                                                  */
/* ------------------------------------------------------------------ */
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
      select jsonb_agg(public.wallet_shipment_json(v_uid, ids.shipment_id) order by sh.updated_at desc)
      from (
        select cs.shipment_id from public.customer_shipments cs where cs.user_id = v_uid
        union
        select cp.shipment_id from public.customer_payments cp where cp.user_id = v_uid
      ) ids
      join public.shipments sh on sh.id = ids.shipment_id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'trackingNumber', sh.tracking_number,
        'amount', p.amount,
        'currency', p.currency,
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
        'currency', w.currency,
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

-- the old four-argument version had no currency
drop function if exists public.request_withdrawal(uuid, numeric, text, text);
create or replace function public.request_withdrawal(
  p_shipment_id uuid, p_currency text, p_amount numeric, p_method text, p_details text
)
returns jsonb
language plpgsql
security definer
set search_path = public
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
revoke all on function public.request_withdrawal(uuid, text, numeric, text, text) from public, anon;
grant execute on function public.request_withdrawal(uuid, text, numeric, text, text) to authenticated;

/* ------------------------------------------------------------------ */
/* Admin functions                                                     */
/* ------------------------------------------------------------------ */
-- paid / withdrawn are now objects per currency, e.g. {"USD": 120, "EUR": 40}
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
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only administrators can see customer wallets.' using errcode = '42501';
  end if;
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
