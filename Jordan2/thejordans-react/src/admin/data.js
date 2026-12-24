/* All dashboard reads and writes go through here: our API at /api/admin/* (admins only). */
import { api } from '../lib/api.js';

/** Calls the admin API; errors come back as friendly messages. */
async function call(path, method = 'GET', body) {
  try {
    return await api(`admin/${path}`, { method, body });
  } catch (err) {
    if (err.status === 401) window.dispatchEvent(new Event('wbx-admin-signed-out'));
    throw friendlyError(err);
  }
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
  if (error?.status === 0) return new Error('Cannot reach the server. Check your internet connection.');
  return new Error(msg);
}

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
  return (await call('shipments')).map(fromRow);
}

export async function getShipment(id) {
  return fromRow(await call(`shipments/${id}`));
}

export async function createShipment(s) {
  return fromRow(await call('shipments', 'POST', toRow(s)));
}

export async function updateShipment(id, s) {
  return fromRow(await call(`shipments/${id}`, 'PUT', toRow(s)));
}

export async function deleteShipment(id) {
  await call(`shipments/${id}`, 'DELETE');
}

export async function addEvent(shipmentId, event) {
  return fromRow(
    await call(`shipments/${shipmentId}/events`, 'POST', {
      status: event.status,
      location: event.location || '',
      note: event.note || '',
      date: event.date,
    })
  );
}

export async function deleteEvent(shipmentId, eventId) {
  return fromRow(await call(`shipments/${shipmentId}/events/${eventId}`, 'DELETE'));
}

/* ---------------- overview ---------------- */
const STATUSES = ['Label Created', 'Facility Received', 'Delayed', 'In Transit', 'Out for Delivery', 'Delivered', 'On Hold', 'Cancelled'];

export async function getStats() {
  const { shipments: ships, quotes: qs, subscribers } = await call('stats');

  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  ships.forEach((s) => (byStatus[s.status] = (byStatus[s.status] || 0) + 1));
  return {
    totals: {
      shipments: ships.length,
      active: byStatus['Facility Received'] + byStatus['Delayed'] + byStatus['In Transit'] + byStatus['Out for Delivery'],
      delivered: byStatus.Delivered,
      quotes: qs.length,
      newQuotes: qs.filter((q) => q.status === 'new').length,
      subscribers: subscribers || 0,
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
  return (await call('quotes')).map(quoteFromRow);
}

export async function setQuoteStatus(id, status) {
  await call(`quotes/${id}`, 'PATCH', { status });
}

export async function deleteQuote(id) {
  await call(`quotes/${id}`, 'DELETE');
}

export async function listSubscribers() {
  return (await call('subscribers')).map((r) => ({ id: r.id, email: r.email, createdAt: r.created_at }));
}

export async function deleteSubscriber(id) {
  await call(`subscribers/${id}`, 'DELETE');
}

/* ---------------- settings / admins ---------------- */
let settingsCache = null;

/** The settings row (snake_case, as stored). Cached for the session. */
export async function getSettings({ fresh = false } = {}) {
  if (!settingsCache || fresh) settingsCache = await call('settings');
  return settingsCache;
}

export async function saveSettings(fields) {
  settingsCache = await call('settings', 'PUT', fields);
  return settingsCache;
}

export async function listAdmins() {
  return call('admins');
}

/** Gives admin access; a password is needed only when the person has no account yet. */
export async function grantAdmin(email, password = '') {
  return call('admins', 'POST', { email, password });
}

export async function removeAdmin(userId) {
  await call(`admins/${userId}`, 'DELETE');
}

/** Confirms the current password, then sets a new one. */
export async function changePassword(_email, currentPassword, newPassword) {
  await call('password', 'POST', { currentPassword, newPassword });
}

/** Copies shipments, history, quotes, subscribers and settings from the old Supabase database. */
export async function importOldData(email, password) {
  return call('import-old', 'POST', { email, password });
}

/* ---------------- email notifications ---------------- */
export async function listEmailLog(shipmentId) {
  return (await call(`shipments/${shipmentId}/emails`)).map((r) => ({
    id: r.id,
    recipient: r.recipient,
    subject: r.subject,
    kind: r.kind,
    ok: r.ok,
    error: r.error,
    createdAt: r.created_at,
  }));
}

/**
 * Emails the sender and receiver now:
 *   'reminder' - a reminder with the current status (and any amount due)
 *   'resend'   - only to people whose last email failed
 *   'custom'   - the admin's own email: extra = { subject, message, to: ['receiver', 'sender'] }
 */
export async function notifyShipment(shipmentId, type, extra = {}) {
  return call(`shipments/${shipmentId}/notify`, 'POST', { type, ...extra });
}

/* ---------------- customers & wallet ---------------- */
const num = (v) => Number(v) || 0;

const perCurrency = (o) => Object.fromEntries(Object.entries(o || {}).map(([c, v]) => [c, num(v)]));

/** Registered website customers with their totals (paid / withdrawn per currency). */
export async function listCustomers() {
  const rows = (await call('customers')) || [];
  return rows.map((c) => ({ ...c, paid: perCurrency(c.paid), withdrawn: perCurrency(c.withdrawn) }));
}

/** One customer's shipments, each with balances per currency. */
export async function getCustomerWallet(userId) {
  const rows = (await call(`customers/${userId}/wallet`)) || [];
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
  const rows = await call(`customers/${userId}/payments`);
  return rows.map((p) => ({ ...p, amount: num(p.amount), trackingNumber: p.tracking_number || '' }));
}

/** Records a payment; the shipment is found by its tracking number. */
export async function addCustomerPayment({ userId, trackingNumber, amount, currency, method, reference, note, paidAt }) {
  await call('payments', 'POST', {
    userId,
    trackingNumber,
    amount: Math.round(Number(amount) * 100) / 100,
    currency: currency || 'USD',
    method: (method || '').trim(),
    reference: (reference || '').trim(),
    note: (note || '').trim(),
    paidAt: paidAt || null,
  });
}

export async function deleteCustomerPayment(id) {
  await call(`payments/${id}`, 'DELETE');
}

/** Withdrawal requests, newest first; optionally only one status or one customer. */
export async function listWithdrawals({ status, userId } = {}) {
  const q = new URLSearchParams();
  if (status) q.set('status', status);
  if (userId) q.set('userId', userId);
  const rows = await call(`withdrawals${q.toString() ? `?${q}` : ''}`);
  return rows.map((w) => ({
    ...w,
    amount: num(w.amount),
    trackingNumber: w.tracking_number || '',
    shipmentStatus: w.shipment_status || '',
  }));
}

/** Marks a pending request as paid (money sent) or rejected. */
export async function processWithdrawal(id, status, adminNote = '') {
  await call(`withdrawals/${id}`, 'PATCH', { status, adminNote: adminNote.trim() });
}
