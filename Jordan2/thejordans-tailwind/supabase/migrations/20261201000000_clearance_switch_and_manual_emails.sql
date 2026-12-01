-- 1) Clearance notice is shown only when the admin switches it on
--    (clearance_visible), not just because an amount is saved. Shipments that
--    show it today keep showing it.
-- 2) Automatic created / status emails become a setting (settings.auto_emails,
--    off by default): the admin composes each email (subject + message) in
--    the dashboard instead.
alter table public.shipments add column if not exists clearance_visible boolean not null default false;
update public.shipments set clearance_visible = true where coalesce(amount_due, 0) > 0;

alter table public.settings add column if not exists auto_emails boolean not null default false;

-- 3) The text of emails written in the dashboard, so a failed one can be resent as it was.
alter table public.email_log add column if not exists message text not null default '';

create or replace function public.track_shipment(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = public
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

create or replace function private.notify_shipment()
returns trigger
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_url text := (select value from private.app_secrets where name = 'notify_url');
  v_secret text := (select value from private.app_secrets where name = 'notify_secret');
  v_type text;
begin
  if tg_op = 'INSERT' then
    v_type := 'created';
  elsif new.status is distinct from old.status then
    v_type := 'status';
  elsif (new.delivery_instruction, new.delivery_instruction_note)
        is distinct from (old.delivery_instruction, old.delivery_instruction_note) then
    v_type := 'delivery_instruction';
  else
    return new;
  end if;

  -- created / status emails only go out automatically when the admin turned
  -- that on (Settings); otherwise the admin writes and sends them from the
  -- dashboard. Delivery-instruction notices to the company always go out.
  if v_type in ('created', 'status')
     and not coalesce((select auto_emails from public.settings where id = 1), false) then
    return new;
  end if;

  if v_url is not null and v_secret is not null then
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('type', v_type, 'shipment_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret),
      timeout_milliseconds := 30000
    );
  end if;
  return new;
end;
$$;
