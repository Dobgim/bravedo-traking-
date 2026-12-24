import { customerAuth } from './customerAuth.js';

/*
 * The signed-in customer's wallet: saved shipments, payments recorded by the
 * company, and withdrawal requests. Everything goes through database functions
 * that only ever act on the signed-in customer's own records
 * (supabase/migrations/*_customer_wallet.sql).
 */

async function call(fn, args) {
  if (!customerAuth) throw new Error('The database connection is not configured yet. Please try again later.');
  const { data, error } = await customerAuth.rpc(fn, args);
  if (error) {
    if (/Failed to fetch|NetworkError|Load failed/i.test(error.message)) {
      throw new Error('We could not reach our server. Please check your connection and try again.');
    }
    if (/JWT|sign in/i.test(error.message)) throw new Error('Your session has expired. Please sign in again.');
    if (/could not find the function|schema cache/i.test(error.message)) {
      throw new Error('Your wallet is being set up. Please check back a little later.');
    }
    throw new Error(error.message || 'Something went wrong. Please try again.');
  }
  return data;
}

const n = (v) => Number(v) || 0;

/** { shipments, payments, withdrawals, totals } */
export async function loadWallet() {
  const data = (await call('my_wallet')) || {};
  const shipments = (data.shipments || []).map((s) => ({
    ...s,
    paid: n(s.paid),
    withdrawn: n(s.withdrawn),
    pending: n(s.pending),
    available: n(s.available),
  }));
  const sum = (key) => shipments.reduce((t, s) => t + s[key], 0);
  const paid = sum('paid');
  const withdrawn = sum('withdrawn');
  const pending = sum('pending');
  const available = sum('available');
  return {
    shipments,
    payments: (data.payments || []).map((p) => ({ ...p, amount: n(p.amount) })),
    withdrawals: (data.withdrawals || []).map((w) => ({ ...w, amount: n(w.amount) })),
    totals: {
      paid,
      withdrawn,
      pending,
      available,
      // money on shipments that are not delivered yet
      locked: Math.max(paid - withdrawn - pending - available, 0),
    },
  };
}

const MESSAGES = {
  not_found: 'We could not find a shipment with this tracking number. Please check it and try again.',
  too_many: 'You have saved the maximum number of shipments.',
  has_payments: 'This shipment has payments recorded on it, so it stays in your account.',
  no_payments: 'There are no payments recorded for this shipment.',
  not_delivered: 'You can withdraw only after this shipment has been delivered.',
  invalid_amount: 'Please enter an amount greater than zero.',
  insufficient: 'The amount is more than the balance available for this shipment.',
  invalid_details: 'Please choose how you want to be paid and enter your payment details.',
};

async function action(fn, args) {
  const res = await call(fn, args);
  if (res && res.ok === false) throw new Error(MESSAGES[res.error] || 'Something went wrong. Please try again.');
  return res;
}

export const linkShipment = (code) => action('link_my_shipment', { p_code: code });
export const unlinkShipment = (id) => action('unlink_my_shipment', { p_shipment_id: id });
export const requestWithdrawal = ({ shipmentId, amount, method, details }) =>
  action('request_withdrawal', { p_shipment_id: shipmentId, p_amount: amount, p_method: method, p_details: details });
export const cancelWithdrawal = (id) => action('cancel_my_withdrawal', { p_id: id });

export const money = (v) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(v) || 0);
