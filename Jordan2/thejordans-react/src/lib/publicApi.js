import { post } from './api.js';

/*
 * The website's only doors into the database: API calls (server/api.js →
 * PUBLIC) that return or accept exactly what a visitor may see or send.
 */
const rpc = (fn, args) => post(`public/${fn}`, args);

/** Shipment for a tracking number, or null when unknown. */
export const trackShipment = (code) => rpc('track_shipment', { p_code: code });

/** Saves the receiver's delivery instruction (the server then emails the company). */
export async function saveDeliveryInstruction(code, instruction, note = '') {
  const data = await rpc('save_delivery_instruction', { p_code: code, p_instruction: instruction, p_note: note });
  const messages = {
    not_found: 'This shipment could not be found.',
    shipment_closed: 'Delivery instructions can no longer be changed for this shipment.',
    invalid_instruction: 'Please select a valid delivery instruction.',
    invalid_note: 'Please add delivery details (up to 500 characters) for Other.',
  };
  if (data?.error) throw new Error(messages[data.error] || 'Could not save your delivery instructions. Please try again.');
  return data;
}

/** Invoice charges for a tracking number (items, tax, payments), or null. */
export const getShipmentInvoice = (code) => rpc('shipment_invoice', { p_code: code });

export const submitQuote = (quote) => rpc('submit_quote', { p: quote });

/** Resolves to 'subscribed' or 'exists'. */
export const subscribe = (email) => rpc('subscribe', { p_email: email });

let settingsPromise = null;
/** Map key + public contact details, fetched once per page load. */
export function getPublicSettings() {
  settingsPromise ??= rpc('get_public_settings', {}).catch((err) => {
    settingsPromise = null;
    throw err;
  });
  return settingsPromise;
}
