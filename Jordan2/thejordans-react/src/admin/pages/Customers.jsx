import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useResource } from '../api.js';
import {
  addCustomerPayment,
  deleteCustomerPayment,
  getCustomerWallet,
  listCustomerPayments,
  listCustomers,
  listWithdrawals,
  processWithdrawal,
} from '../data.js';
import { EmptyState, ErrorBox, Icon, Loading, PageHeader, StatusBadge, formatDate } from '../ui.jsx';
import { currencyOptions, money, moneyList } from '../../lib/currencies.js';

/*
 * Customers & wallet.
 *
 * /customers      pending withdrawal requests + every registered customer
 * /customers/:id  one customer: balances per shipment, record a payment,
 *                 payment history, withdrawal history
 *
 * A customer can withdraw money only from a Delivered shipment; the database
 * checks this when they ask. Here the admin sends the money, then marks the
 * request Paid (or Rejects it with a reason the customer sees).
 */

const W_TONE = { pending: 'warn', paid: 'ok', rejected: 'bad' };
const W_LABEL = { pending: 'Pending', paid: 'Paid out', rejected: 'Rejected' };
const METHODS = ['Bank transfer', 'Cash', 'PayPal', 'Zelle', 'Cash App', 'Venmo', 'Card', 'Other'];

function WBadge({ status }) {
  return <span className={`badge badge--${W_TONE[status] || 'neutral'}`}>{W_LABEL[status] || status}</span>;
}

/** Paid / Reject buttons for one pending request. */
function ProcessButtons({ w, onDone, onError }) {
  const [busy, setBusy] = useState(false);
  const run = async (status) => {
    const note =
      status === 'paid'
        ? window.prompt(`Mark ${money(w.amount, w.currency)} as paid out?\n\nOptional note for the customer (e.g. transfer reference):`, '')
        : window.prompt(`Reject this request for ${money(w.amount, w.currency)}?\n\nReason (the customer sees it):`, '');
    if (note === null) return;
    setBusy(true);
    try {
      await processWithdrawal(w.id, status, note);
      await onDone();
    } catch (err) {
      onError(err.message);
    }
    setBusy(false);
  };
  return (
    <span className="row-actions" style={{ gap: 6 }}>
      <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={() => run('paid')}>
        <Icon name="check" size={14} /> Paid
      </button>
      <button type="button" className="btn btn--danger-ghost btn--sm" disabled={busy} onClick={() => run('rejected')}>
        Reject
      </button>
    </span>
  );
}

/* ------------------------------------------------------------------ */

export default function Customers() {
  const navigate = useNavigate();
  const customers = useResource(listCustomers);
  const pending = useResource(() => listWithdrawals({ status: 'pending' }));
  const [query, setQuery] = useState('');
  const [actionError, setActionError] = useState('');

  const byId = Object.fromEntries((customers.data || []).map((c) => [c.id, c]));
  const q = query.trim().toLowerCase();
  const list = (customers.data || []).filter(
    (c) => !q || [c.email, c.name, c.phone].some((v) => String(v || '').toLowerCase().includes(q))
  );
  const reloadAll = async () => {
    await Promise.all([pending.reload(), customers.reload()]);
  };

  return (
    <>
      <PageHeader title="Customers" subtitle="Website accounts, their payments and withdrawal requests." />
      {actionError && <ErrorBox message={actionError} />}

      <section className="card">
        <div className="card__head">
          <h2>Withdrawal requests</h2>
          <span className={`badge badge--${pending.data?.length ? 'warn' : 'neutral'}`}>{pending.data?.length || 0} pending</span>
        </div>
        {pending.loading && !pending.data ? (
          <Loading />
        ) : pending.error ? (
          <div className="card__body">
            <ErrorBox message={pending.error} onRetry={pending.reload} />
          </div>
        ) : !pending.data.length ? (
          <EmptyState icon="check" title="Nothing waiting">
            When a customer asks to withdraw money from a delivered shipment, the request appears here.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Shipment</th>
                  <th>Pay by</th>
                  <th>Amount</th>
                  <th>Requested</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {pending.data.map((w) => (
                  <tr key={w.id}>
                    <td>
                      <Link to={`/customers/${w.user_id}`} className="strong">
                        {byId[w.user_id]?.name || byId[w.user_id]?.email || 'Customer'}
                      </Link>
                      <div className="muted small">{byId[w.user_id]?.email}</div>
                    </td>
                    <td>
                      <span className="mono">{w.trackingNumber}</span>
                      <div>
                        <StatusBadge status={w.shipmentStatus} />
                      </div>
                    </td>
                    <td>
                      <span className="strong">{w.method}</span>
                      <div className="small" style={{ whiteSpace: 'pre-line', maxWidth: 280 }}>
                        {w.details}
                      </div>
                    </td>
                    <td className="strong">{money(w.amount, w.currency)}</td>
                    <td className="muted">{formatDate(w.created_at, true)}</td>
                    <td>
                      <ProcessButtons w={w} onDone={reloadAll} onError={setActionError} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card__head">
          <h2>All customers</h2>
          <input
            type="search"
            className="search-input"
            placeholder="Search name, email or phone"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ maxWidth: 260, height: 36, padding: '0 12px', border: '1px solid var(--line)', borderRadius: 8 }}
          />
        </div>
        {customers.loading && !customers.data ? (
          <Loading />
        ) : customers.error ? (
          <div className="card__body">
            <ErrorBox message={customers.error} onRetry={customers.reload} />
          </div>
        ) : !list.length ? (
          <EmptyState icon="users" title={q ? 'No matching customers' : 'No customers yet'}>
            People who create an account on the website (Sign Up) appear here.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Joined</th>
                  <th>Shipments</th>
                  <th>Total paid</th>
                  <th>Withdrawn</th>
                  <th aria-label="Requests" />
                </tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.id} className="is-clickable" onClick={() => navigate(`/customers/${c.id}`)}>
                    <td>
                      <span className="strong">{c.name || '—'}</span>
                      <div className="muted small">
                        {c.email}
                        {!c.confirmed && ' · email not confirmed'}
                      </div>
                    </td>
                    <td className="muted">{c.phone || '—'}</td>
                    <td className="muted">{formatDate(c.createdAt)}</td>
                    <td>{c.shipments}</td>
                    <td className="strong">{moneyList(c.paid)}</td>
                    <td>{moneyList(c.withdrawn)}</td>
                    <td>{c.pendingRequests > 0 && <span className="badge badge--warn">{c.pendingRequests} request(s)</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

/* ------------------------------------------------------------------ */

const today = () => new Date().toISOString().slice(0, 10);
const emptyPayment = (currency = 'USD') => ({ trackingNumber: '', amount: '', currency, method: METHODS[0], reference: '', note: '', paidAt: today() });

export function CustomerDetail() {
  const { id } = useParams();
  const customers = useResource(listCustomers);
  const wallet = useResource(() => getCustomerWallet(id), [id]);
  const payments = useResource(() => listCustomerPayments(id), [id]);
  const withdrawals = useResource(() => listWithdrawals({ userId: id }), [id]);
  const [form, setForm] = useState(emptyPayment);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const customer = (customers.data || []).find((c) => c.id === id);
  const reloadAll = async () => {
    await Promise.all([wallet.reload(), payments.reload(), withdrawals.reload(), customers.reload()]);
  };
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const back = (
    <Link to="/customers" className="back-link">
      <Icon name="back" size={14} /> Customers
    </Link>
  );

  if (customers.loading && !customers.data) return <>{<PageHeader title="Customer" back={back} />}<Loading /></>;
  if (customers.error) return <>{<PageHeader title="Customer" back={back} />}<ErrorBox message={customers.error} onRetry={customers.reload} /></>;
  if (!customer) {
    return (
      <>
        <PageHeader title="Customer" back={back} />
        <ErrorBox message="This customer could not be found." />
      </>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    const amount = Number(form.amount);
    if (!(amount > 0)) return setError('Enter an amount greater than zero.');
    setBusy(true);
    setError('');
    setDone('');
    try {
      await addCustomerPayment({ userId: id, ...form });
      setDone(`${money(amount, form.currency)} recorded for ${form.trackingNumber.trim().toUpperCase()}. The customer sees it in their account now.`);
      setForm({ ...emptyPayment(form.currency), trackingNumber: form.trackingNumber });
      await reloadAll();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  const removePayment = async (p) => {
    if (!window.confirm(`Delete the payment of ${money(p.amount, p.currency)} for ${p.trackingNumber}? The customer will no longer see it.`)) return;
    try {
      await deleteCustomerPayment(p.id);
      await reloadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const ships = wallet.data || [];
  const totals = { paid: {}, available: {}, pending: {}, withdrawn: {} };
  ships.forEach((s) =>
    s.balances.forEach((b) => Object.keys(totals).forEach((k) => (totals[k][b.currency] = (totals[k][b.currency] || 0) + b[k])))
  );

  return (
    <>
      <PageHeader
        title={customer.name || customer.email}
        subtitle={`${customer.email}${customer.phone ? ' · ' + customer.phone : ''} · joined ${formatDate(customer.createdAt)}`}
        back={back}
      />

      <div className="stats">
        {[
          ['Total paid', totals.paid, 'navy'],
          ['Available to withdraw', totals.available, 'green'],
          ['Pending requests', totals.pending, 'amber'],
          ['Paid out', totals.withdrawn, 'red'],
        ].map(([label, value, tone]) => (
          <div key={label} className="card stat">
            <span className={`stat__icon stat__icon--${tone}`}>
              <Icon name={tone === 'green' ? 'check' : tone === 'red' ? 'arrow' : 'box'} />
            </span>
            <span className="stat__value" style={{ fontSize: 20, overflowWrap: 'anywhere' }}>{moneyList(value)}</span>
            <span className="stat__label">{label}</span>
          </div>
        ))}
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="card__head">
            <h2>Record a payment</h2>
          </div>
          <form className="card__body stack stack--tight" onSubmit={submit}>
            {error && <ErrorBox message={error} />}
            {done && <div className="alert alert--success">{done}</div>}
            <div className="form-grid">
              <label className="field">
                <span>Tracking number</span>
                <input
                  value={form.trackingNumber}
                  onChange={set('trackingNumber')}
                  list="wbx-customer-ships"
                  placeholder="e.g. WBX-123456"
                  required
                  style={{ textTransform: 'uppercase' }}
                />
                <datalist id="wbx-customer-ships">
                  {ships.map((s) => (
                    <option key={s.id} value={s.trackingNumber} />
                  ))}
                </datalist>
              </label>
              <label className="field">
                <span>Amount</span>
                <input type="number" min="0.01" step="0.01" value={form.amount} onChange={set('amount')} required />
              </label>
              <label className="field">
                <span>Currency</span>
                <select value={form.currency} onChange={set('currency')}>
                  {currencyOptions().map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Method</span>
                <select value={form.method} onChange={set('method')}>
                  {METHODS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Date paid</span>
                <input type="date" value={form.paidAt} onChange={set('paidAt')} max={today()} required />
              </label>
              <label className="field">
                <span>Reference (optional)</span>
                <input value={form.reference} onChange={set('reference')} maxLength={120} placeholder="Receipt or transaction ID" />
              </label>
              <label className="field">
                <span>Note (optional)</span>
                <input value={form.note} onChange={set('note')} maxLength={500} placeholder="Shown to the customer" />
              </label>
            </div>
            <p className="form-note">
              The shipment is added to the customer&apos;s account automatically. They can withdraw this money only after the
              shipment&apos;s status is <strong>Delivered</strong>.
            </p>
            <div className="form-actions">
              <button type="submit" className="btn btn--primary" disabled={busy}>
                <Icon name="plus" size={16} />
                {busy ? 'Saving…' : 'Record payment'}
              </button>
            </div>
          </form>
        </section>

        <section className="card">
          <div className="card__head">
            <h2>Shipments &amp; balances</h2>
          </div>
          {wallet.loading && !wallet.data ? (
            <Loading />
          ) : wallet.error ? (
            <div className="card__body">
              <ErrorBox message={wallet.error} onRetry={wallet.reload} />
            </div>
          ) : !ships.length ? (
            <EmptyState icon="box" title="No shipments yet">
              Shipments the customer saves, or that you record a payment for, appear here.
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Shipment</th>
                    <th>Paid</th>
                    <th>Available</th>
                  </tr>
                </thead>
                <tbody>
                  {ships.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <Link to={`/shipments/${s.id}`} className="mono">
                          {s.trackingNumber}
                        </Link>
                        <div>
                          <StatusBadge status={s.status} />
                        </div>
                      </td>
                      <td className="strong">
                        {s.balances.length ? s.balances.map((b) => <div key={b.currency}>{money(b.paid, b.currency)}</div>) : '—'}
                      </td>
                      <td>
                        {!s.balances.length ? (
                          <span className="muted small">—</span>
                        ) : s.delivered ? (
                          s.balances.map((b) => (
                            <div key={b.currency}>
                              <span className="strong">{money(b.available, b.currency)}</span>
                              {b.pending > 0 && <span className="muted small"> · {money(b.pending, b.currency)} requested</span>}
                            </div>
                          ))
                        ) : (
                          <span className="muted small">Locked until delivered</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="card">
        <div className="card__head">
          <h2>Payments</h2>
        </div>
        {payments.loading && !payments.data ? (
          <Loading />
        ) : payments.error ? (
          <div className="card__body">
            <ErrorBox message={payments.error} onRetry={payments.reload} />
          </div>
        ) : !payments.data.length ? (
          <EmptyState icon="box" title="No payments recorded">
            Use the form above each time this customer pays you, in any currency.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Shipment</th>
                  <th>Method</th>
                  <th>Reference / note</th>
                  <th>Amount</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {payments.data.map((p) => (
                  <tr key={p.id}>
                    <td className="muted">{formatDate(p.paid_at)}</td>
                    <td className="mono">{p.trackingNumber}</td>
                    <td>{p.method || '—'}</td>
                    <td className="muted small">{[p.reference, p.note].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="strong">{money(p.amount, p.currency)}</td>
                    <td className="row-actions">
                      <button type="button" className="icon-btn icon-btn--danger" onClick={() => removePayment(p)} aria-label="Delete payment">
                        <Icon name="trash" size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card__head">
          <h2>Withdrawals</h2>
        </div>
        {withdrawals.loading && !withdrawals.data ? (
          <Loading />
        ) : withdrawals.error ? (
          <div className="card__body">
            <ErrorBox message={withdrawals.error} onRetry={withdrawals.reload} />
          </div>
        ) : !withdrawals.data.length ? (
          <EmptyState icon="check" title="No withdrawal requests">
            Requests this customer makes from delivered shipments appear here.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Requested</th>
                  <th>Shipment</th>
                  <th>Pay by</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {withdrawals.data.map((w) => (
                  <tr key={w.id}>
                    <td className="muted">{formatDate(w.created_at, true)}</td>
                    <td className="mono">{w.trackingNumber}</td>
                    <td>
                      <span className="strong">{w.method}</span>
                      <div className="small" style={{ whiteSpace: 'pre-line', maxWidth: 280 }}>
                        {w.details}
                      </div>
                    </td>
                    <td className="strong">{money(w.amount, w.currency)}</td>
                    <td>
                      <WBadge status={w.status} />
                      {w.admin_note && <div className="muted small">{w.admin_note}</div>}
                    </td>
                    <td>{w.status === 'pending' && <ProcessButtons w={w} onDone={reloadAll} onError={setError} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
