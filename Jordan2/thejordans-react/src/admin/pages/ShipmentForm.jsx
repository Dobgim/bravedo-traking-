import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import ShipmentMap from '../../components/ShipmentMap.jsx';
import { DEFAULT_SPEEDS, formatKm } from '../../lib/tracking.js';
import { useResource } from '../api.js';
import {
  addEvent,
  createShipment,
  deleteEvent,
  deleteShipment,
  getSettings,
  getShipment,
  listEmailLog,
  notifyShipment,
  updateShipment,
} from '../data.js';
import { computeInvoice, formatMoney, normaliseInvoice } from '../invoice.js';
import { locateRoute } from '../route.js';
import { ErrorBox, FREIGHT_TYPES, Icon, Loading, PageHeader, SERVICES, STATUSES, StatusBadge, formatDate } from '../ui.jsx';

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'XAF', 'NGN', 'GHS', 'ZAR', 'AED'];

const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocalInput = (value) => (value ? new Date(value).toISOString() : null);
const trackUrlFor = (code) => `${window.location.origin}/track?code=${encodeURIComponent(code)}`;
const dateIn = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);

const blankInvoice = (settings) => ({
  currency: settings?.currency || 'USD',
  taxRate: settings?.tax_rate ?? 0,
  items: [{ description: 'Freight charges', quantity: 1, unitPrice: '' }],
  discount: '',
  amountPaid: '',
  paymentMethod: 'Bank transfer',
  dueDate: dateIn(14),
  notes: '',
});

const EMPTY = {
  trackingNumber: '',
  status: 'Label Created',
  origin: '',
  destination: '',
  freightType: 'Truck Freight',
  service: '',
  weight: '',
  dimensions: '',
  estimatedDelivery: '',
  departureAt: '',
  speedKmh: DEFAULT_SPEEDS['Truck Freight'],
  notes: '',
  amountDue: '',
  clearanceNote: '',
  clearanceVisible: false,
  sender: { name: '', phone: '', email: '' },
  receiver: { name: '', phone: '', email: '', address: '', postalCode: '' },
  invoice: null, // filled from Settings once they load
};

const toForm = (s) => ({
  trackingNumber: s.trackingNumber,
  status: s.status,
  origin: s.origin,
  destination: s.destination,
  freightType: s.freightType || 'Truck Freight',
  service: s.service || '',
  weight: s.weight || '',
  dimensions: s.dimensions || '',
  estimatedDelivery: s.estimatedDelivery || '',
  departureAt: toLocalInput(s.departureAt),
  speedKmh: s.speedKmh ?? DEFAULT_SPEEDS[s.freightType] ?? 60,
  notes: s.notes || '',
  amountDue: s.amountDue ?? '',
  clearanceNote: s.clearanceNote || '',
  clearanceVisible: s.clearanceVisible === true,
  sender: { ...EMPTY.sender, ...s.sender },
  receiver: { ...EMPTY.receiver, ...s.receiver },
  invoice: {
    ...blankInvoice(null),
    ...s.invoice,
    items: s.invoice?.items?.length ? s.invoice.items : blankInvoice(null).items,
  },
});

// "Create shipment" on a quote request pre-fills the form from it
const fromQuote = (q) => {
  const freightType = FREIGHT_TYPES.includes(q.freightType) ? q.freightType : EMPTY.freightType;
  return {
    ...EMPTY,
    origin: q.origin || '',
    destination: q.destination || '',
    freightType,
    speedKmh: DEFAULT_SPEEDS[freightType],
    service: SERVICES.includes(q.service) ? q.service : '',
    dimensions: q.dimensions || '',
    sender: { name: q.name || '', phone: q.phone || '', email: q.email || '' },
    notes: q.incoterms ? `Incoterms: ${q.incoterms}` : '',
  };
};

const routeOf = (s) => ({
  originLat: s.originLat,
  originLng: s.originLng,
  destLat: s.destLat,
  destLng: s.destLng,
  routePolyline: s.routePolyline,
  routeDistanceKm: s.routeDistanceKm,
});
const NO_ROUTE = { originLat: null, originLng: null, destLat: null, destLng: null, routePolyline: null, routeDistanceKm: null };

export default function ShipmentForm() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const location = useLocation();
  const { data: settings } = useResource(() => getSettings());

  const [form, setForm] = useState(() =>
    isNew ? (location.state?.fromQuote ? fromQuote(location.state.fromQuote) : EMPTY) : null
  );
  const [shipment, setShipment] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(location.state?.notice || '');
  const [warning, setWarning] = useState(location.state?.warning || '');

  // new shipments take their currency and tax rate from Settings
  useEffect(() => {
    if (settings) setForm((f) => (f && !f.invoice ? { ...f, invoice: blankInvoice(settings) } : f));
  }, [settings]);

  useEffect(() => {
    if (isNew) return undefined;
    let active = true;
    getShipment(id)
      .then((s) => {
        if (!active) return;
        setShipment(s);
        setForm(toForm(s));
      })
      .catch((err) => active && setLoadError(err.message));
    return () => {
      active = false;
    };
  }, [id, isNew]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setParty = (party, key) => (e) => setForm((f) => ({ ...f, [party]: { ...f[party], [key]: e.target.value } }));
  const setFreight = (e) => {
    const freightType = e.target.value;
    setForm((f) => ({ ...f, freightType, speedKmh: DEFAULT_SPEEDS[freightType] ?? f.speedKmh }));
  };
  const invoiceOf = (f) => f.invoice || blankInvoice(settings);
  const setInvoice = (key) => (e) => setForm((f) => ({ ...f, invoice: { ...invoiceOf(f), [key]: e.target.value } }));
  const setItem = (index, key) => (e) =>
    setForm((f) => {
      const inv = invoiceOf(f);
      return { ...f, invoice: { ...inv, items: inv.items.map((it, i) => (i === index ? { ...it, [key]: e.target.value } : it)) } };
    });
  const addItem = () =>
    setForm((f) => {
      const inv = invoiceOf(f);
      return { ...f, invoice: { ...inv, items: [...inv.items, { description: '', quantity: 1, unitPrice: '' }] } };
    });
  const removeItem = (index) =>
    setForm((f) => {
      const inv = invoiceOf(f);
      return { ...f, invoice: { ...inv, items: inv.items.filter((_, i) => i !== index) } };
    });

  const save = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setWarning('');
    if (!form.origin.trim() || !form.destination.trim() || !form.receiver.name.trim()) {
      setError("Origin, destination and the receiver's name are required.");
      return;
    }

    try {
      const addressChanged = !shipment || form.origin.trim() !== shipment.origin || form.destination.trim() !== shipment.destination;
      const needsRoute = addressChanged || form.freightType !== shipment.freightType || shipment.originLat === null;
      let route = shipment ? routeOf(shipment) : NO_ROUTE;
      let warn = '';

      if (needsRoute) {
        setSaving('Locating the route on the map…');
        try {
          const located = await locateRoute(form, settings?.google_maps_api_key);
          route = located;
          warn = located.note;
        } catch (err) {
          if (addressChanged) route = NO_ROUTE;
          warn = `${err.message} The shipment was saved without a map.`;
        }
      }

      setSaving('Saving…');
      const payload = {
        ...form,
        ...route,
        departureAt: fromLocalInput(form.departureAt),
        speedKmh: Number(form.speedKmh) || DEFAULT_SPEEDS[form.freightType] || 60,
        invoice: normaliseInvoice(invoiceOf(form)),
      };

      if (isNew) {
        const created = await createShipment(payload);
        navigate(`/shipments/${created.id}`, {
          replace: true,
          state: {
            notice: `Shipment ${created.trackingNumber} created. Share this tracking number with your customer.`,
            warning: warn,
          },
        });
        return;
      }
      const updated = await updateShipment(id, payload);
      setShipment(updated);
      setForm(toForm(updated));
      setNotice('Changes saved.');
      setWarning(warn);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete shipment ${shipment.trackingNumber}? Customers will no longer be able to track it.`)) return;
    try {
      await deleteShipment(id);
      navigate('/shipments', { replace: true });
    } catch (err) {
      setError(err.message);
    }
  };

  const back = (
    <Link to="/shipments" className="back-link">
      <Icon name="back" size={14} /> Shipments
    </Link>
  );

  if (loadError) {
    return (
      <>
        <PageHeader title="Shipment" back={back} />
        <ErrorBox message={loadError} />
      </>
    );
  }
  if (!form) {
    return (
      <>
        <PageHeader title="Shipment" back={back} />
        <Loading />
      </>
    );
  }

  const invoice = invoiceOf(form);
  const totals = computeInvoice(invoice);
  const money = (v) => formatMoney(v, invoice.currency);

  return (
    <>
      <PageHeader
        back={back}
        title={isNew ? 'New shipment' : shipment.trackingNumber}
        subtitle={
          isNew ? (
            location.state?.fromQuote
              ? 'Pre-filled from a quote request — check the details and save.'
              : 'Leave the tracking number empty to generate one.'
          ) : (
            <>
              <StatusBadge status={shipment.status} />
              <span className="muted">
                · Invoice {shipment.invoiceNumber} · Created {formatDate(shipment.createdAt)}
              </span>
            </>
          )
        }
        actions={
          !isNew && (
            <>
              <Link to={`/shipments/${id}/invoice`} className="btn btn--ghost">
                <Icon name="quote" size={16} />
                Invoice
              </Link>
              <button type="button" className="btn btn--danger-ghost" onClick={remove}>
                <Icon name="trash" size={16} />
                Delete
              </button>
            </>
          )
        }
      />

      {notice && (
        <div className="alert alert--success">
          <span>{notice}</span>
          {shipment && (
            <a className="btn btn--ghost btn--sm" href={trackUrlFor(shipment.trackingNumber)} target="_blank" rel="noreferrer">
              <Icon name="external" size={14} />
              View on website
            </a>
          )}
        </div>
      )}
      {warning && <div className="alert alert--warn">{warning}</div>}

      <div className={isNew ? '' : 'grid-2 grid-2--form'}>
        <form className="stack" onSubmit={save}>
          {error && <ErrorBox message={error} />}

          <section className="card">
            <div className="card__head">
              <h2>Shipment</h2>
            </div>
            <div className="card__body form-grid">
              <label className="field">
                <span>
                  Tracking number <em className="hint">{isNew ? 'optional' : ''}</em>
                </span>
                <input className="mono" value={form.trackingNumber} onChange={set('trackingNumber')} placeholder="Auto-generated" />
              </label>
              <label className="field">
                <span>Status</span>
                <select value={form.status} onChange={set('status')}>
                  {STATUSES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Freight type</span>
                <select value={form.freightType} onChange={setFreight}>
                  {FREIGHT_TYPES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Service</span>
                <select value={form.service} onChange={set('service')}>
                  <option value="">Standard</option>
                  {SERVICES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Weight</span>
                <input value={form.weight} onChange={set('weight')} placeholder="e.g. 250 kg" />
              </label>
              <label className="field">
                <span>Dimensions</span>
                <input value={form.dimensions} onChange={set('dimensions')} placeholder="L × W × H" />
              </label>
              <label className="field">
                <span>Estimated delivery</span>
                <input type="date" value={form.estimatedDelivery} onChange={set('estimatedDelivery')} />
              </label>
            </div>
          </section>

          <section className="card">
            <div className="card__head">
              <h2>Clearance</h2>
              {form.clearanceVisible && Number(form.amountDue) > 0 ? (
                <span className="badge badge--bad">Shown on tracking page</span>
              ) : (
                <span className="badge badge--neutral">Hidden</span>
              )}
            </div>
            <div className="card__body form-grid">
              <label className="span-2" style={{ display: 'flex', gap: 10, alignItems: 'center', cursor: 'pointer', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={form.clearanceVisible}
                  onChange={(e) => setForm((f) => ({ ...f, clearanceVisible: e.target.checked }))}
                  style={{ width: 18, height: 18 }}
                />
                Show “Clearance Required” on the tracking page
              </label>
              <label className="field">
                <span>Amount due ({invoiceOf(form).currency || settings?.currency || 'USD'})</span>
                <input type="number" min="0" step="0.01" value={form.amountDue} onChange={set('amountDue')} placeholder="e.g. 255.00" />
              </label>
              <label className="field span-2">
                <span>Clearance requirements</span>
                <textarea
                  value={form.clearanceNote}
                  onChange={set('clearanceNote')}
                  maxLength={1000}
                  placeholder="Outstanding payment required to release this shipment."
                />
              </label>
              <p className="form-note span-2">
                The <strong>Clearance Required</strong> box (your message, the amount and a Contact Support button) only appears on the
                tracking page when the box above is ticked and an amount is set. Untick it and save to hide it again.
              </p>
            </div>
          </section>

          <section className="card">
            <div className="card__head">
              <h2>Route &amp; movement</h2>
              {shipment?.routeDistanceKm ? (
                <span className="muted small">
                  {formatKm(shipment.routeDistanceKm)} {shipment.routePolyline ? 'by road' : 'direct line'}
                </span>
              ) : null}
            </div>
            <div className="card__body form-grid">
              <label className="field">
                <span>Origin *</span>
                <input value={form.origin} onChange={set('origin')} placeholder="City, country" required />
              </label>
              <label className="field">
                <span>Destination *</span>
                <input value={form.destination} onChange={set('destination')} placeholder="City, country" required />
              </label>
              <label className="field">
                <span>
                  Departure <em className="hint">when it starts moving</em>
                </span>
                <input type="datetime-local" value={form.departureAt} onChange={set('departureAt')} />
              </label>
              <label className="field">
                <span>
                  Average speed <em className="hint">km/h</em>
                </span>
                <input type="number" min="1" max="1200" step="1" value={form.speedKmh} onChange={set('speedKmh')} />
              </label>
              <p className="form-note span-2">
                The package moves on the map only while the status is <strong>In Transit</strong> or{' '}
                <strong>Out for Delivery</strong>, at this real-world speed (road 60, rail 80, sea 30, air 750 km/h). Any
                other status holds it exactly where it is. Leave the departure empty to start from the time it goes In
                Transit.
              </p>
            </div>
          </section>

          <div className="grid-2 grid-2--even">
            <section className="card">
              <div className="card__head">
                <h2>Sender</h2>
                <span className="muted small">Billed on the invoice</span>
              </div>
              <div className="card__body stack stack--tight">
                <label className="field">
                  <span>Name</span>
                  <input value={form.sender.name} onChange={setParty('sender', 'name')} />
                </label>
                <label className="field">
                  <span>Phone</span>
                  <input type="tel" value={form.sender.phone} onChange={setParty('sender', 'phone')} />
                </label>
                <label className="field">
                  <span>Email</span>
                  <input type="email" value={form.sender.email} onChange={setParty('sender', 'email')} />
                </label>
              </div>
            </section>

            <section className="card">
              <div className="card__head">
                <h2>Receiver</h2>
              </div>
              <div className="card__body stack stack--tight">
                <label className="field">
                  <span>Name *</span>
                  <input value={form.receiver.name} onChange={setParty('receiver', 'name')} required />
                </label>
                <label className="field">
                  <span>Phone</span>
                  <input type="tel" value={form.receiver.phone} onChange={setParty('receiver', 'phone')} />
                </label>
                <label className="field">
                  <span>Email</span>
                  <input type="email" value={form.receiver.email} onChange={setParty('receiver', 'email')} />
                </label>
                <label className="field">
                  <span>Delivery address</span>
                  <input value={form.receiver.address} onChange={setParty('receiver', 'address')} />
                </label>
                <label className="field">
                  <span>Postal code</span>
                  <input value={form.receiver.postalCode} onChange={setParty('receiver', 'postalCode')} autoComplete="off" placeholder="e.g. 60606" />
                </label>
              </div>
            </section>
          </div>

          <section className="card">
            <div className="card__head">
              <h2>Billing &amp; invoice</h2>
              <span className={`badge badge--${totals.status === 'Paid' ? 'ok' : totals.status === 'Unpaid' ? 'bad' : 'warn'}`}>
                {totals.status}
              </span>
            </div>
            <div className="card__body stack stack--tight">
              <div className="form-grid form-grid--3">
                <label className="field">
                  <span>Currency</span>
                  <select value={invoice.currency} onChange={setInvoice('currency')}>
                    {[...new Set([invoice.currency, ...CURRENCIES])].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Due date</span>
                  <input type="date" value={invoice.dueDate || ''} onChange={setInvoice('dueDate')} />
                </label>
                <label className="field">
                  <span>Payment method</span>
                  <input value={invoice.paymentMethod} onChange={setInvoice('paymentMethod')} placeholder="e.g. Bank transfer" />
                </label>
              </div>

              <div className="table-wrap">
                <table className="items">
                  <thead>
                    <tr>
                      <th>Description</th>
                      <th className="col-qty">Qty</th>
                      <th className="col-price">Unit price</th>
                      <th className="col-amount">Amount</th>
                      <th className="col-x" aria-label="Remove" />
                    </tr>
                  </thead>
                  <tbody>
                    {invoice.items.map((it, i) => (
                      <tr key={i}>
                        <td>
                          <input value={it.description} onChange={setItem(i, 'description')} placeholder="e.g. Road freight" aria-label="Description" />
                        </td>
                        <td className="col-qty">
                          <input type="number" min="0" step="any" inputMode="decimal" value={it.quantity} onChange={setItem(i, 'quantity')} placeholder="Qty" aria-label="Quantity" />
                        </td>
                        <td className="col-price">
                          <input type="number" min="0" step="0.01" inputMode="decimal" value={it.unitPrice} onChange={setItem(i, 'unitPrice')} placeholder="Unit price" aria-label="Unit price" />
                        </td>
                        <td className="col-amount">{money((parseFloat(it.quantity) || 0) * (parseFloat(it.unitPrice) || 0))}</td>
                        <td className="col-x">
                          <button type="button" className="icon-btn icon-btn--danger icon-btn--sm" onClick={() => removeItem(i)} aria-label="Remove line">
                            <Icon name="trash" size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <button type="button" className="btn btn--ghost btn--sm" onClick={addItem}>
                  <Icon name="plus" size={14} />
                  Add line
                </button>
              </div>

              <div className="billing-foot">
                <div className="stack stack--tight">
                  <div className="form-grid form-grid--3">
                    <label className="field">
                      <span>Discount</span>
                      <input type="number" min="0" step="0.01" value={invoice.discount} onChange={setInvoice('discount')} />
                    </label>
                    <label className="field">
                      <span>Tax rate %</span>
                      <input type="number" min="0" max="100" step="0.01" value={invoice.taxRate} onChange={setInvoice('taxRate')} />
                    </label>
                    <label className="field">
                      <span>Amount paid</span>
                      <input type="number" min="0" step="0.01" value={invoice.amountPaid} onChange={setInvoice('amountPaid')} />
                    </label>
                  </div>
                  <label className="field">
                    <span>
                      Note on the invoice <em className="hint">optional</em>
                    </span>
                    <textarea rows={2} value={invoice.notes} onChange={setInvoice('notes')} />
                  </label>
                </div>
                <dl className="totals">
                  <div>
                    <dt>Subtotal</dt>
                    <dd>{money(totals.subtotal)}</dd>
                  </div>
                  {totals.discount > 0 && (
                    <div>
                      <dt>Discount</dt>
                      <dd>−{money(totals.discount)}</dd>
                    </div>
                  )}
                  <div>
                    <dt>Tax ({totals.taxRate}%)</dt>
                    <dd>{money(totals.tax)}</dd>
                  </div>
                  <div className="totals__grand">
                    <dt>Total</dt>
                    <dd>{money(totals.total)}</dd>
                  </div>
                  <div>
                    <dt>Balance due</dt>
                    <dd>{money(totals.balance)}</dd>
                  </div>
                </dl>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card__head">
              <h2>Internal notes</h2>
              <span className="muted small">Not shown to customers</span>
            </div>
            <div className="card__body">
              <label className="field">
                <textarea value={form.notes} onChange={set('notes')} rows={3} aria-label="Internal notes" />
              </label>
            </div>
          </section>

          <div className="form-actions">
            <Link to="/shipments" className="btn btn--ghost">
              Cancel
            </Link>
            <button type="submit" className="btn btn--primary" disabled={Boolean(saving)}>
              <Icon name="check" size={16} />
              {saving || (isNew ? 'Create shipment' : 'Save changes')}
            </button>
          </div>
        </form>

        {!isNew && (
          <aside className="stack">
            <TrackingCode shipment={shipment} />

            <EmailNotifications shipment={shipment} />

            <section className="card">
              <div className="card__head">
                <h2>Live position</h2>
                <StatusBadge status={shipment.status} />
              </div>
              <div className="card__body">
                {settings ? (
                  <ShipmentMap shipment={shipment} apiKey={settings.google_maps_api_key} height={300} />
                ) : (
                  <Loading label="Loading map…" />
                )}
              </div>
            </section>

            <TrackingHistory
              shipment={shipment}
              onChange={(s) => {
                setShipment(s);
                setForm((f) => ({ ...f, status: s.status }));
              }}
            />
          </aside>
        )}
      </div>
    </>
  );
}

function TrackingCode({ shipment }) {
  const [copied, setCopied] = useState(false);
  const trackUrl = trackUrlFor(shipment.trackingNumber);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shipment.trackingNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard can be unavailable on insecure origins */
    }
  };

  return (
    <section className="card tracking-code">
      <div className="card__body">
        <span className="muted small">Customer tracking number</span>
        <div className="tracking-code__row">
          <strong className="mono">{shipment.trackingNumber}</strong>
        </div>
        <p className="muted small">Customers enter this in the “Track your order” box, or scan the QR code on the invoice.</p>
        <div className="tracking-code__actions">
          <button type="button" className="btn btn--ghost btn--sm" onClick={copy}>
            <Icon name={copied ? 'check' : 'copy'} size={14} />
            {copied ? 'Copied' : 'Copy'}
          </button>
          <a className="btn btn--ghost btn--sm" href={trackUrl} target="_blank" rel="noreferrer">
            <Icon name="external" size={14} />
            Customer view
          </a>
          <Link className="btn btn--ghost btn--sm" to={`/shipments/${shipment.id}/invoice`}>
            <Icon name="quote" size={14} />
            Invoice
          </Link>
        </div>
      </div>
    </section>
  );
}

/*
 * Emails to the sender and receiver. The admin writes them: "Write email" and
 * "Send reminder" open a form (recipients, subject, message) pre-filled with a
 * suggested text; nothing is sent until "Send email". After a status change
 * the form opens by itself (unless automatic emails are on in Settings).
 * "Resend failed" retries the people whose last email did not go out.
 */
const STATUS_TEXT = {
  'Label Created': 'has a shipping label and is waiting to be handed over to us.',
  'Facility Received': 'has arrived at our facility and is being prepared for departure.',
  'In Transit': 'is on its way to the destination.',
  'Out for Delivery': 'is out for delivery and will arrive soon.',
  Delivered: 'has been delivered.',
  Delayed: 'is delayed. We are working to get it moving again and will update you shortly.',
  'On Hold': 'is temporarily on hold. Our team will update you shortly.',
  Cancelled: 'has been cancelled. Contact us if you have any questions.',
};

/** A suggested subject + message the admin can edit before sending. */
function suggestEmail(s, kind) {
  const tn = s.trackingNumber;
  const due = s.clearanceVisible && Number(s.amountDue) > 0;
  const money = (() => {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: s.invoice?.currency || 'USD' }).format(Number(s.amountDue));
    } catch {
      return `${s.invoice?.currency || 'USD'} ${Number(s.amountDue).toFixed(2)}`;
    }
  })();
  const clearance = due
    ? `\n\n${s.clearanceNote || 'An outstanding clearance payment is required to release this shipment.'}\nAmount due: ${money}. Please contact our support team to arrange payment.`
    : '';
  const route = `from ${s.origin} to ${s.destination}`;
  if (kind === 'blank') return { subject: '', message: '' };
  if (kind === 'reminder') {
    return {
      subject: due ? `Reminder: payment required to release shipment ${tn}` : `Reminder: your shipment ${tn} is ${s.status}`,
      message: `This is a friendly reminder about your shipment ${tn} ${route}, which ${STATUS_TEXT[s.status] || `is ${s.status}.`}${clearance}\n\nYou can follow it live on the map with the button below. If you have any questions, simply reply to this email.`,
    };
  }
  return {
    subject: `Shipment ${tn} is now ${s.status}`,
    message: `We would like to let you know that your shipment ${tn} ${route} ${STATUS_TEXT[s.status] || `is now ${s.status}.`}${clearance}\n\nYou can follow it live on the map with the button below. If you have any questions, simply reply to this email.`,
  };
}

function EmailNotifications({ shipment }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);
  const [draft, setDraft] = useState(null); // { subject, message, to: { receiver, sender } } while writing
  const lastStatus = useRef(shipment.status);
  const panel = useRef(null);

  const emails = {
    receiver: String(shipment.receiver?.email || '').trim(),
    sender: String(shipment.sender?.email || '').trim(),
  };
  const valid = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  const hasRecipients = valid(emails.receiver) || valid(emails.sender);

  const load = () => listEmailLog(shipment.id).then(setRows).catch(() => setRows([]));

  const open = (kind) => {
    setNotice(null);
    setDraft({ ...suggestEmail(shipment, kind), to: { receiver: valid(emails.receiver), sender: valid(emails.sender) } });
    setTimeout(() => panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  useEffect(() => {
    let active = true;
    const refresh = () =>
      listEmailLog(shipment.id)
        .then((r) => active && setRows(r))
        .catch(() => active && setRows([]));
    refresh();
    const timer = setTimeout(refresh, 9000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [shipment.id, shipment.status]);

  // "Send reminder" in the shipments list opens this page with ?email=reminder
  useEffect(() => {
    const want = new URLSearchParams(window.location.search).get('email');
    if (want && hasRecipients) open(want === 'reminder' ? 'reminder' : 'blank');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // after a status change, offer the email (unless the database sends them automatically)
  useEffect(() => {
    if (lastStatus.current === shipment.status) return;
    lastStatus.current = shipment.status;
    if (!hasRecipients) return;
    getSettings()
      .then((st) => {
        if (st?.auto_emails === false) open('status');
      })
      .catch(() => open('status'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shipment.status]);

  const latest = new Map();
  for (const r of rows || []) {
    if (r.kind === 'delivery_instruction') continue;
    const key = r.recipient.toLowerCase();
    if (!latest.has(key)) latest.set(key, r);
  }
  const failed = [...latest.values()].filter((r) => !r.ok).length;

  const report = (res, what) => {
    const n = res?.sent || 0;
    if (n && !res.failed) setNotice({ ok: true, text: `${what} sent (${n} email${n > 1 ? 's' : ''}).` });
    else if (n) setNotice({ ok: false, text: `Sent ${n}, ${res.failed} failed: ${res.error || 'unknown error'}` });
    else if (res?.failed) setNotice({ ok: false, text: `Could not send: ${res.error || 'unknown error'}` });
    else setNotice({ ok: !res?.error, text: res?.error || 'Nothing to send.' });
  };

  const send = async (e) => {
    e.preventDefault();
    const to = ['receiver', 'sender'].filter((r) => draft.to[r] && valid(emails[r]));
    if (!to.length) return setNotice({ ok: false, text: 'Choose at least one recipient.' });
    setBusy('send');
    setNotice(null);
    try {
      const res = await notifyShipment(shipment.id, 'custom', { subject: draft.subject.trim(), message: draft.message.trim(), to });
      report(res, 'Email');
      if (res?.sent && !res.failed) setDraft(null);
    } catch (err) {
      setNotice({ ok: false, text: err.message });
    } finally {
      setBusy('');
      load();
    }
  };

  const resend = async () => {
    setBusy('resend');
    setNotice(null);
    try {
      report(await notifyShipment(shipment.id, 'resend'), 'Failed emails');
    } catch (err) {
      setNotice({ ok: false, text: err.message });
    } finally {
      setBusy('');
      load();
    }
  };

  return (
    <section className="card" ref={panel} id="email-customer">
      <div className="card__head">
        <h2>Email customer</h2>
        <span className="muted small">Sender &amp; receiver</span>
      </div>
      <div className="card__body">
        {!draft && (
          <div className="tracking-code__actions" style={{ marginTop: 0, marginBottom: 12 }}>
            <button type="button" className="btn btn--primary btn--sm" onClick={() => open('reminder')} disabled={!!busy || !hasRecipients}>
              <Icon name="mail" size={14} />
              Send reminder
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => open('blank')} disabled={!!busy || !hasRecipients}>
              <Icon name="edit" size={14} />
              Write email
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={resend} disabled={!!busy || failed === 0}>
              {busy === 'resend' ? 'Sending…' : `Resend failed${failed ? ` (${failed})` : ''}`}
            </button>
          </div>
        )}
        {!hasRecipients && <p className="form-note">Add a sender or receiver email address (and save) to email the customer.</p>}

        {draft && (
          <form onSubmit={send} className="stack stack--tight" style={{ marginBottom: 14, padding: 14, border: '1px solid var(--line, #e3e5ee)', borderRadius: 10 }}>
            <div className="field">
              <span>To</span>
              {['receiver', 'sender'].map((r) => (
                <label key={r} style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400, cursor: valid(emails[r]) ? 'pointer' : 'default' }}>
                  <input
                    type="checkbox"
                    checked={!!draft.to[r] && valid(emails[r])}
                    disabled={!valid(emails[r])}
                    onChange={(e) => setDraft((d) => ({ ...d, to: { ...d.to, [r]: e.target.checked } }))}
                  />
                  <span>
                    {r === 'receiver' ? 'Receiver' : 'Sender'}: {valid(emails[r]) ? emails[r] : <em className="muted">no email address</em>}
                  </span>
                </label>
              ))}
            </div>
            <label className="field">
              <span>Subject (topic) *</span>
              <input value={draft.subject} onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))} maxLength={200} required placeholder="e.g. Your shipment is on hold" />
            </label>
            <label className="field">
              <span>Message *</span>
              <textarea
                value={draft.message}
                onChange={(e) => setDraft((d) => ({ ...d, message: e.target.value }))}
                rows={8}
                maxLength={5000}
                required
                placeholder="Write your message to the customer…"
              />
            </label>
            <p className="form-note" style={{ margin: 0 }}>
              Sent from support@worldbridgexpress.com with your logo, the shipment details and a “Track your shipment” button under your message.
            </p>
            <div className="tracking-code__actions" style={{ marginTop: 4 }}>
              <button type="submit" className="btn btn--primary btn--sm" disabled={!!busy || !draft.subject.trim() || !draft.message.trim()}>
                <Icon name="mail" size={14} />
                {busy === 'send' ? 'Sending…' : 'Send email'}
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setDraft(null)} disabled={busy === 'send'}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {notice && (
          <p className="small" role="status" style={{ margin: '0 0 8px', color: notice.ok ? '#0a7a3d' : 'var(--bad, #c2000a)' }}>
            {notice.text}
          </p>
        )}
        {rows === null ? (
          <Loading />
        ) : rows.length === 0 ? (
          <p className="form-note">No emails have been sent for this shipment yet.</p>
        ) : (
          <ul className="list" style={{ padding: 0, margin: 0 }}>
            {rows.slice(0, 8).map((r) => (
              <li key={r.id} style={{ padding: '9px 0', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <div className="strong" style={{ overflowWrap: 'anywhere' }}>{r.recipient}</div>
                  <div className="muted small">{r.subject}</div>
                  {!r.ok && r.error && (
                    <div className="small" style={{ color: 'var(--bad, #c2000a)', overflowWrap: 'anywhere' }}>
                      {friendlyMailError(r.error)}
                    </div>
                  )}
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <span className={`badge badge--${r.ok ? 'ok' : 'bad'}`}>{r.ok ? 'Sent' : 'Not sent'}</span>
                  <div className="muted small">{formatDate(r.createdAt)}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Plain-language reason for a failed email. */
function friendlyMailError(error) {
  const e = String(error || '');
  if (/close_notify|connection|ECONN|timed out|timeout|socket/i.test(e)) return 'The mail server dropped the connection. Use “Resend failed” to try again.';
  if (/550|5\.1\.1|does not exist|unknown user|no such user/i.test(e)) return 'This email address does not exist — check it for typos.';
  if (/552|quota|out of storage|full/i.test(e)) return 'The recipient’s mailbox is full.';
  if (/auth|535|invalid login/i.test(e)) return 'The email password in Supabase is wrong (SMTP_PASS).';
  return e.length > 160 ? e.slice(0, 160) + '…' : e;
}

const localNow = () => toLocalInput(new Date().toISOString());

function TrackingHistory({ shipment, onChange }) {
  const [draft, setDraft] = useState(() => ({ status: shipment.status, location: '', note: '', date: localNow() }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (key) => (e) => setDraft((d) => ({ ...d, [key]: e.target.value }));

  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const updated = await addEvent(shipment.id, { ...draft, date: fromLocalInput(draft.date) || new Date().toISOString() });
      onChange(updated);
      setDraft({ status: updated.status, location: '', note: '', date: localNow() });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (event) => {
    if (!window.confirm('Delete this tracking update?')) return;
    try {
      onChange(await deleteEvent(shipment.id, event.id));
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <>
      <section className="card">
        <div className="card__head">
          <h2>Post tracking update</h2>
        </div>
        <form className="card__body stack stack--tight" onSubmit={add}>
          {error && <ErrorBox message={error} />}
          <div className="form-grid">
            <label className="field">
              <span>Status</span>
              <select value={draft.status} onChange={set('status')}>
                {STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Date &amp; time</span>
              <input type="datetime-local" value={draft.date} onChange={set('date')} required />
            </label>
          </div>
          <label className="field">
            <span>Location</span>
            <input value={draft.location} onChange={set('location')} placeholder="e.g. Dallas, TX hub" />
          </label>
          <label className="field">
            <span>Note for the customer</span>
            <input value={draft.note} onChange={set('note')} placeholder="e.g. Departed regional hub" />
          </label>
          <button type="submit" className="btn btn--dark" disabled={busy}>
            <Icon name="plus" size={16} />
            {busy ? 'Posting…' : 'Post update'}
          </button>
        </form>
      </section>

      <section className="card">
        <div className="card__head">
          <h2>Tracking history</h2>
          <span className="muted small">
            {shipment.events.length} update{shipment.events.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="card__body">
          {shipment.events.length ? (
            <ol className="timeline">
              {shipment.events.map((ev) => (
                <li key={ev.id}>
                  <div className="timeline__head">
                    <StatusBadge status={ev.status} />
                    <button type="button" className="icon-btn icon-btn--danger icon-btn--sm" onClick={() => remove(ev)} aria-label="Delete update">
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                  {(ev.location || ev.note) && <p className="timeline__text">{[ev.location, ev.note].filter(Boolean).join(' — ')}</p>}
                  <span className="muted small">{formatDate(ev.date, true)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">No updates yet.</p>
          )}
        </div>
      </section>
    </>
  );
}
