/* All dashboard reads and writes go through here (Supabase, protected by RLS). */
import { supabase } from '../lib/supabase.js';

function database() {
  if (!supabase) throw new Error('The database connection is not configured yet.');
  return supabase;
}

function friendlyError(error) {
  const msg = error?.message || 'Something went wrong.';
  if (error?.code === '23505' && msg.includes('tracking_number')) return new Error('Another shipment already uses this tracking number.');
  if (error?.code === '23514' && msg.includes('tracking_number')) {
    return new Error('The tracking number may only use letters, numbers and dashes (4–40 characters).');
  }
  if (error?.code === '23514' && msg.includes('currency_check')) return new Error('This currency is not accepted.');
  if (error?.code === '23514') return new Error('Some details are missing or invalid. Please check the required fields.');
  if (error?.code === '23503' && /customer_(payments|withdrawals)/.test(msg)) {
    return new Error('This shipment has customer payments or withdrawals recorded on it, so it cannot be deleted.');
  }
  if (/currency/i.test(msg) && /does not exist|schema cache|could not find/i.test(msg)) {
    return new Error('Currencies are not set up in the database yet. Run the wallet_currencies migration in Supabase.');
  }
  if (/could not find the function|schema cache/i.test(msg) && /admin_customer|customer_/.test(msg)) {
    return new Error('The customer wallet is not set up in the database yet. Run the customer_wallet migration in Supabase.');
  }
  if (error?.code === 'PGRST116') return new Error('Not found, or you no longer have access.');
  if (/JWT|not authenticated|invalid claim/i.test(msg)) return new Error('Your session has expired. Please sign in again.');
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return new Error('Cannot reach the database. Check your internet connection.');
  return new Error(msg);
}

const must = ({ data, error }) => {
  if (error) throw friendlyError(error);
  return data;
};

const numOrNull = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/* ---------------- shipments ---------------- */
export const fromRow = (r) => ({
  id: r.id,
  trackingNumber: r.tracking_number,
  invoiceNumber: r.invoice_number,
  status: r.status,
  origin: r.origin,
  destination: r.destination,
  originLat: numOrNull(r.origin_lat),
  originLng: numOrNull(r.origin_lng),
  destLat: numOrNull(r.dest_lat),
  destLng: numOrNull(r.dest_lng),
  routePolyline: r.route_polyline,
  routeDistanceKm: numOrNull(r.route_distance_km),
  freightType: r.freight_type,
  service: r.service,
  weight: r.weight,
  dimensions: r.dimensions,
  estimatedDelivery: r.estimated_delivery,
  departureAt: r.departure_at,
  speedKmh: numOrNull(r.speed_kmh),
  progressKm: numOrNull(r.progress_km),
  progressAt: r.progress_at,
  sender: r.sender || {},
  receiver: r.receiver || {},
  notes: r.notes || '',
  invoice: r.invoice || {},
  amountDue: numOrNull(r.amount_due),
  clearanceNote: r.clearance_note || '',
  clearanceVisible: r.clearance_visible === true,
  deliveryInstruction: r.delivery_instruction || '',
  deliveryInstructionNote: r.delivery_instruction_note || '',
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  events: (r.shipment_events || [])
    .map((e) => ({ id: e.id, date: e.date, status: e.status, location: e.location, note: e.note, createdAt: e.created_at }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
});

// progress_km / progress_at are deliberately absent: the database maintains them
const toRow = (s) => ({
  tracking_number: s.trackingNumber || '',
  status: s.status,
  origin: s.origin.trim(),
  destination: s.destination.trim(),
  origin_lat: numOrNull(s.originLat),
  origin_lng: numOrNull(s.originLng),
  dest_lat: numOrNull(s.destLat),
  dest_lng: numOrNull(s.destLng),
  route_polyline: s.routePolyline || null,
  route_distance_km: numOrNull(s.routeDistanceKm),
  freight_type: s.freightType,
  service: s.service || '',
  weight: s.weight || '',
  dimensions: s.dimensions || '',
  estimated_delivery: s.estimatedDelivery || null,
  departure_at: s.departureAt || null,
  speed_kmh: numOrNull(s.speedKmh) || 60,
  sender: s.sender || {},
  receiver: s.receiver || {},
  notes: s.notes || '',
  invoice: s.invoice || {},
  amount_due: numOrNull(s.amountDue),
  clearance_note: (s.clearanceNote || '').trim(),
  clearance_visible: !!s.clearanceVisible,
});

export async function listShipments() {
  return must(await database().from('shipments').select('*').order('updated_at', { ascending: false })).map(fromRow);
}

export async function getShipment(id) {
  return fromRow(must(await database().from('shipments').select('*, shipment_events(*)').eq('id', id).single()));
}

export async function createShipment(s) {
  const row = must(await database().from('shipments').insert(toRow(s)).select('id').single());
  return getShipment(row.id);
}

export async function updateShipment(id, s) {
  must(await database().from('shipments').update(toRow(s)).eq('id', id).select('id').single());
  return getShipment(id);
}

export async function deleteShipment(id) {
  must(await database().from('shipments').delete().eq('id', id));
}

export async function addEvent(shipmentId, event) {
  must(
    await database().from('shipment_events').insert({
      shipment_id: shipmentId,
      status: event.status,
      location: event.location || '',
      note: event.note || '',
      date: event.date,
    })
  );
  return getShipment(shipmentId);
}

export async function deleteEvent(shipmentId, eventId) {
  must(await database().from('shipment_events').delete().eq('id', eventId));
  return getShipment(shipmentId);
}

/* ---------------- overview ---------------- */
const STATUSES = ['Label Created', 'Facility Received', 'Delayed', 'In Transit', 'Out for Delivery', 'Delivered', 'On Hold', 'Cancelled'];

export async function getStats() {
  const [shipments, quotes, subscribers] = await Promise.all([
    database().from('shipments').select('id, tracking_number, status, origin, destination, updated_at').order('updated_at', { ascending: false }),
    database().from('quotes').select('id, name, email, origin, destination, status, created_at').order('created_at', { ascending: false }),
    database().from('subscribers').select('id', { count: 'exact', head: true }),
  ]);
  const ships = must(shipments);
  const qs = must(quotes);
  if (subscribers.error) throw friendlyError(subscribers.error);

  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  ships.forEach((s) => (byStatus[s.status] = (byStatus[s.status] || 0) + 1));
  return {
    totals: {
      shipments: ships.length,
      active: byStatus['Facility Received'] + byStatus['Delayed'] + byStatus['In Transit'] + byStatus['Out for Delivery'],
      delivered: byStatus.Delivered,
      quotes: qs.length,
      newQuotes: qs.filter((q) => q.status === 'new').length,
      subscribers: subscribers.count || 0,
    },
    byStatus,
    recentShipments: ships.slice(0, 6).map((r) => ({
      id: r.id,
      trackingNumber: r.tracking_number,
      status: r.status,
      origin: r.origin,
      destination: r.destination,
      updatedAt: r.updated_at,
    })),
    recentQuotes: qs.slice(0, 5).map(quoteFromRow),
  };
}

/* ---------------- quotes / subscribers ---------------- */
const quoteFromRow = (r) => ({
  id: r.id,
  name: r.name,
  email: r.email,
  phone: r.phone,
  dimensions: r.dimensions,
  freightType: r.freight_type,
  incoterms: r.incoterms,
  origin: r.origin,
  destination: r.destination,
  service: r.service,
  status: r.status,
  createdAt: r.created_at,
});

export async function listQuotes() {
  return must(await database().from('quotes').select('*').order('created_at', { ascending: false })).map(quoteFromRow);
}

export async function setQuoteStatus(id, status) {
  must(await database().from('quotes').update({ status, updated_at: new Date().toISOString() }).eq('id', id));
}

export async function deleteQuote(id) {
  must(await database().from('quotes').delete().eq('id', id));
}

export async function listSubscribers() {
  return must(await database().from('subscribers').select('*').order('created_at', { ascending: false })).map((r) => ({
    id: r.id,
    email: r.email,
    createdAt: r.created_at,
  }));
}

export async function deleteSubscriber(id) {
  must(await database().from('subscribers').delete().eq('id', id));
}

/* ---------------- settings / admins ---------------- */
let settingsCache = null;

/** The settings row (snake_case, as stored). Cached for the session. */
export async function getSettings({ fresh = false } = {}) {
  if (!settingsCache || fresh) {
    settingsCache = must(await database().from('settings').select('*').eq('id', 1).single());
  }
  return settingsCache;
}

export async function saveSettings(fields) {
  settingsCache = must(
    await database()
      .from('settings')
      .update({ ...fields, updated_at: new Date().toISOString() })
      .eq('id', 1)
      .select('*')
      .single()
  );
  return settingsCache;
}

export async function listAdmins() {
  return must(await database().from('admins').select('*').order('created_at', { ascending: true }));
}

export async function grantAdmin(email) {
  return must(await database().rpc('grant_admin', { p_email: email }));
}

export async function removeAdmin(userId) {
  must(await database().from('admins').delete().eq('user_id', userId));
}

/** Confirms the current password, then sets a new one. */
export async function changePassword(email, currentPassword, newPassword) {
  const check = await database().auth.signInWithPassword({ email, password: currentPassword });
  if (check.error) throw new Error('Your current password is incorrect.');
  const { error } = await database().auth.updateUser({ password: newPassword });
  if (error) throw friendlyError(error);
}

/* ---------------- email notifications ---------------- */
export async function listEmailLog(shipmentId) {
  return must(
    await database().from('email_log').select('*').eq('shipment_id', shipmentId).order('created_at', { ascending: false }).limit(25)
  ).map((r) => ({ id: r.id, recipient: r.recipient, subject: r.subject, kind: r.kind, ok: r.ok, error: r.error, createdAt: r.created_at }));
}

/**
 * Asks the notify-shipment function to email the sender and receiver now:
 *   'reminder' - a reminder with the current status (and any amount due)
 *   'resend'   - only to people whose last email failed
 *   'custom'   - the admin's own email: extra = { subject, message, to: ['receiver', 'sender'] }
 */
export async function notifyShipment(shipmentId, type, extra = {}) {
  const { data, error } = await database().functions.invoke('notify-shipment', { body: { type, shipment_id: shipmentId, ...extra } });
  if (error) {
    let msg = error.message;
    try {
      msg = (await error.context.json()).error || msg;
    } catch {
      /* not a JSON error body */
    }
    throw friendlyError({ message: msg });
  }
  return data;
}

/* ---------------- customers & wallet ---------------- */
const num = (v) => Number(v) || 0;

const perCurrency = (o) => Object.fromEntries(Object.entries(o || {}).map(([c, v]) => [c, num(v)]));

/** Registered website customers with their totals (paid / withdrawn per currency). */
export async function listCustomers() {
  const rows = must(await database().rpc('admin_customers')) || [];
  return rows.map((c) => ({ ...c, paid: perCurrency(c.paid), withdrawn: perCurrency(c.withdrawn) }));
}

/** One customer's shipments, each with balances per currency. */
export async function getCustomerWallet(userId) {
  const rows = must(await database().rpc('admin_customer_wallet', { p_user: userId })) || [];
  return rows.map((r) => ({
    ...r,
    balances: (r.balances || []).map((b) => ({
      currency: b.currency || 'USD',
      paid: num(b.paid),
      withdrawn: num(b.withdrawn),
      pending: num(b.pending),
      available: num(b.available),
    })),
  }));
}

export async function listCustomerPayments(userId) {
  const rows = must(
    await database()
      .from('customer_payments')
      .select('*, shipments(tracking_number)')
      .eq('user_id', userId)
      .order('paid_at', { ascending: false })
      .order('created_at', { ascending: false })
  );
  return rows.map((p) => ({ ...p, amount: num(p.amount), trackingNumber: p.shipments?.tracking_number || '' }));
}

/** Records a payment; the shipment is found by its tracking number. */
export async function addCustomerPayment({ userId, trackingNumber, amount, currency, method, reference, note, paidAt }) {
  const code = String(trackingNumber || '').replace(/\s/g, '').toUpperCase();
  const ship = must(await database().from('shipments').select('id').eq('tracking_number', code).maybeSingle());
  if (!ship) throw new Error(`There is no shipment with tracking number ${code || '(empty)'}.`);
  must(
    await database()
      .from('customer_payments')
      .insert({
        user_id: userId,
        shipment_id: ship.id,
        amount: Math.round(Number(amount) * 100) / 100,
        currency: currency || 'USD',
        method: method.trim(),
        reference: reference.trim(),
        note: note.trim(),
        paid_at: paidAt || undefined,
      })
  );
}

export async function deleteCustomerPayment(id) {
  must(await database().from('customer_payments').delete().eq('id', id));
}

/** Withdrawal requests, newest first; optionally only one status or one customer. */
export async function listWithdrawals({ status, userId } = {}) {
  let q = database().from('customer_withdrawals').select('*, shipments(tracking_number, status)').order('created_at', { ascending: false });
  if (status) q = q.eq('status', status);
  if (userId) q = q.eq('user_id', userId);
  return must(await q).map((w) => ({
    ...w,
    amount: num(w.amount),
    trackingNumber: w.shipments?.tracking_number || '',
    shipmentStatus: w.shipments?.status || '',
  }));
}

/** Marks a pending request as paid (money sent) or rejected. */
export async function processWithdrawal(id, status, adminNote = '') {
  must(
    await database()
      .from('customer_withdrawals')
      .update({ status, admin_note: adminNote.trim() })
      .eq('id', id)
      .eq('status', 'pending')
      .select('id')
      .single()
  );
}
