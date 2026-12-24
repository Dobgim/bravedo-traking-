/*
 * Currencies for the customer wallet: every ISO 4217 currency the browser
 * knows, except the CFA francs (XOF, XAF), which are not accepted. The
 * database refuses them too (customer_wallet migrations).
 */
export const EXCLUDED = ['XOF', 'XAF'];

// shown first in pickers
const POPULAR = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'JPY', 'CNY', 'NGN', 'GHS', 'ZAR', 'KES', 'AED', 'INR', 'MXN', 'BRL'];

// fallback for older browsers without Intl.supportedValuesOf
const FALLBACK = [
  ...POPULAR,
  'ARS', 'BDT', 'BGN', 'CLP', 'COP', 'CZK', 'DKK', 'DZD', 'EGP', 'ETB', 'HKD', 'HUF', 'IDR', 'ILS', 'ISK', 'JMD',
  'KRW', 'KWD', 'LKR', 'MAD', 'MYR', 'NOK', 'NZD', 'PEN', 'PHP', 'PKR', 'PLN', 'QAR', 'RON', 'RUB', 'RWF', 'SAR',
  'SEK', 'SGD', 'THB', 'TND', 'TRY', 'TWD', 'TZS', 'UAH', 'UGX', 'VND', 'XCD', 'ZMW',
];

let names;
const nameOf = (code) => {
  try {
    names = names || new Intl.DisplayNames(['en'], { type: 'currency' });
    return names.of(code) || code;
  } catch {
    return code;
  }
};

let cached;
/** [{ code, label }] - popular first, then A-Z. */
export function currencyOptions() {
  if (cached) return cached;
  let all = [];
  try {
    all = Intl.supportedValuesOf('currency');
  } catch {
    all = FALLBACK;
  }
  const set = new Set(all.filter((c) => /^[A-Z]{3}$/.test(c) && !EXCLUDED.includes(c)));
  const popular = POPULAR.filter((c) => set.has(c));
  const rest = [...set].filter((c) => !POPULAR.includes(c)).sort();
  cached = [...popular, ...rest].map((code) => ({ code, label: `${code} — ${nameOf(code)}` }));
  return cached;
}

/** "€1,250.00", "$80.00", "NGN 12,000.00" ... */
export function money(value, currency = 'USD') {
  const n = Number(value) || 0;
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

/** Several currencies at once: { USD: 10, EUR: 5 } -> "$10.00 · €5.00" (zero amounts left out). */
export function moneyList(byCurrency, empty = money(0, 'USD')) {
  const parts = Object.entries(byCurrency || {})
    .filter(([, v]) => Math.abs(Number(v) || 0) > 0.0001)
    .sort(([a], [b]) => (a === 'USD' ? -1 : b === 'USD' ? 1 : a.localeCompare(b)))
    .map(([c, v]) => money(v, c));
  return parts.length ? parts.join(' · ') : empty;
}
