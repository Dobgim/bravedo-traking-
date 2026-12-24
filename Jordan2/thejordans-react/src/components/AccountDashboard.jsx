import { useCallback, useEffect, useState } from 'react';
import { authMessage, customerAuth, nextPath, useCustomer } from '../lib/customerAuth.js';
import { cancelWithdrawal, linkShipment, loadWallet, money, moneyList, requestWithdrawal, unlinkShipment } from '../lib/wallet.js';
import './account.css';

/*
 * /account - the customer dashboard (hand-written).
 *
 * Overview: wallet balance and the customer's saved shipments. Payments: every
 * payment the company recorded for them. Withdrawals: their requests and
 * status. Profile: name, phone, password, sign out.
 *
 * Money for a shipment can be withdrawn only once that shipment is Delivered;
 * the database enforces this too (request_withdrawal), the page only explains it.
 */

const SITE = 'WorldBridgeXpress';
const TABS = [
  ['overview', 'Overview'],
  ['payments', 'Payments'],
  ['withdrawals', 'Withdrawals'],
  ['profile', 'Profile'],
];
const METHODS = ['Bank transfer', 'PayPal', 'Zelle', 'Cash App', 'Venmo', 'Other'];
const STATUS_TONE = {
  Delivered: 'ok',
  'In Transit': 'info',
  'Facility Received': 'info',
  'Out for Delivery': 'warn',
  Delayed: 'warn',
  'On Hold': 'warn',
  Cancelled: 'bad',
};
const W_STATUS = { pending: ['Pending', 'warn'], paid: ['Paid out', 'ok'], rejected: ['Rejected', 'bad'] };

const date = (v, time = false) =>
  v
    ? new Date(time || String(v).length > 10 ? v : `${v}T12:00:00`).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        ...(time ? { hour: 'numeric', minute: '2-digit' } : {}),
      })
    : '—';

const I = {
  wallet: 'M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zm14 7h.01',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  clock: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  check: 'M5 12l5 5L20 7',
  box: 'M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8',
  plus: 'M12 5v14M5 12h14',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  x: 'M6 6l12 12M18 6L6 18',
  out: 'M12 3v12M7 10l5 5 5-5M5 21h14',
};
const Svg = ({ d, size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

function Alert({ kind = 'error', children, onClose }) {
  return (
    <div className={`wbd-alert wbd-alert--${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span>{children}</span>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Dismiss">
          <Svg d={I.x} size={16} />
        </button>
      )}
    </div>
  );
}

function Badge({ tone = 'neutral', children }) {
  return <span className={`wbd-badge wbd-badge--${tone}`}>{children}</span>;
}

/* ------------------------------------------------------------------ */

export default function AccountDashboard() {
  const { user, loading } = useCustomer();
  const [tab, setTab] = useState(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    return TABS.some(([id]) => id === t) ? t : 'overview';
  });
  const [wallet, setWallet] = useState(null);
  const [walletError, setWalletError] = useState('');
  const [flash, setFlash] = useState(null);
  const [withdrawFor, setWithdrawFor] = useState(null);

  useEffect(() => {
    document.title = `My Account – ${SITE}`;
  }, []);

  useEffect(() => {
    if (!loading && !user) window.location.replace('/login?next=' + encodeURIComponent('/account'));
  }, [user, loading]);

  const reload = useCallback(async () => {
    try {
      setWallet(await loadWallet());
      setWalletError('');
    } catch (err) {
      setWalletError(err.message);
    }
  }, []);

  useEffect(() => {
    if (user) reload();
  }, [user, reload]);

  const go = (id) => {
    setTab(id);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', id);
    url.searchParams.delete('welcome');
    window.history.replaceState(null, '', url);
  };

  if (loading || !user) {
    return (
      <div id="pxl-main" className="wbd">
        <div className="wbd-wrap">
          <p className="wbd-muted">Loading your account…</p>
        </div>
      </div>
    );
  }

  const name = user.user_metadata?.full_name || '';
  const first = (name || user.email).split(/[ @]/)[0];
  const welcome = new URLSearchParams(window.location.search).get('welcome');
  const next = nextPath('');
  const pendingCount = wallet?.withdrawals.filter((w) => w.status === 'pending').length || 0;

  return (
    <div id="pxl-main" className="wbd">
      <header className="wbd-hero">
        <div className="wbd-wrap wbd-hero__in">
          <div>
            <span className="wbd-eyebrow">My account</span>
            <h1>Hello, {first}</h1>
            <p>Your shipments, payments and withdrawals in one place.</p>
          </div>
          <div className="wbd-hero__balance">
            <span>Available to withdraw</span>
            <strong>{wallet ? moneyList(wallet.totals.available) : '—'}</strong>
          </div>
        </div>
        <nav className="wbd-wrap wbd-tabs" role="tablist" aria-label="Account sections">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={tab === id ? 'is-active' : ''}
              onClick={() => go(id)}
            >
              {label}
              {id === 'withdrawals' && pendingCount > 0 && <i className="wbd-tabs__dot">{pendingCount}</i>}
            </button>
          ))}
        </nav>
      </header>

      <div className="wbd-wrap wbd-body">
        {welcome && <Alert kind="ok">Your email address is confirmed — welcome to {SITE}!</Alert>}
        {welcome && next.startsWith('/track') && (
          <a className="wbd-btn" href={next} style={{ marginBottom: 20 }}>
            Continue to your shipment
          </a>
        )}
        {flash && (
          <Alert kind={flash.kind} onClose={() => setFlash(null)}>
            {flash.text}
          </Alert>
        )}
        {walletError && tab !== 'profile' && (
          <Alert kind="error">
            {walletError}{' '}
            <button type="button" className="wbd-linkbtn" onClick={reload}>
              Try again
            </button>
          </Alert>
        )}

        {tab === 'overview' && (
          <Overview wallet={wallet} reload={reload} setFlash={setFlash} onWithdraw={setWithdrawFor} go={go} />
        )}
        {tab === 'payments' && <Payments wallet={wallet} />}
        {tab === 'withdrawals' && <Withdrawals wallet={wallet} reload={reload} setFlash={setFlash} />}
        {tab === 'profile' && <Profile user={user} />}
      </div>

      {withdrawFor && (
        <WithdrawDialog
          shipment={withdrawFor.shipment}
          balance={withdrawFor.balance}
          onClose={() => setWithdrawFor(null)}
          onDone={async () => {
            setWithdrawFor(null);
            await reload();
            setFlash({ kind: 'ok', text: 'Your withdrawal request has been sent. We will let you know once the money is on its way.' });
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Overview({ wallet, reload, setFlash, onWithdraw, go }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const add = async (e) => {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    setErr('');
    try {
      await linkShipment(code.trim());
      setCode('');
      await reload();
      setFlash({ kind: 'ok', text: 'The shipment has been added to your account.' });
    } catch (error) {
      setErr(error.message);
    }
    setBusy(false);
  };

  const remove = async (s) => {
    if (!window.confirm(`Remove ${s.trackingNumber} from your account?`)) return;
    try {
      await unlinkShipment(s.id);
      await reload();
    } catch (error) {
      setFlash({ kind: 'error', text: error.message });
    }
  };

  const t = wallet?.totals;
  const cards = [
    { label: 'Total paid', value: t?.paid, icon: I.wallet, tone: 'navy', note: `${wallet?.payments.length ?? 0} payment(s)` },
    { label: 'Available to withdraw', value: t?.available, icon: I.check, tone: 'green', note: 'From delivered shipments' },
    { label: 'Locked until delivery', value: t?.locked, icon: I.lock, tone: 'amber', note: 'Released when delivered' },
    { label: 'Withdrawn', value: t?.withdrawn, icon: I.out, tone: 'red', note: t && Object.values(t.pending).some((v) => v > 0) ? `${moneyList(t.pending)} pending` : 'Paid out to you' },
  ];

  return (
    <>
      <div className="wbd-stats">
        {cards.map((c) => (
          <div key={c.label} className="wbd-card wbd-stat">
            <span className={`wbd-stat__icon wbd-stat__icon--${c.tone}`}>
              <Svg d={c.icon} />
            </span>
            <span className="wbd-stat__label">{c.label}</span>
            <strong className="wbd-stat__value">{wallet ? moneyList(c.value) : '—'}</strong>
            <span className="wbd-stat__note">{c.note}</span>
          </div>
        ))}
      </div>

      <section className="wbd-card">
        <div className="wbd-card__head">
          <div>
            <h2>My shipments</h2>
            <p>Add your tracking number to follow your package and see the money linked to it.</p>
          </div>
        </div>
        <form className="wbd-add" onSubmit={add}>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Enter your tracking number"
            aria-label="Tracking number"
            autoCapitalize="characters"
          />
          <button type="submit" className="wbd-btn" disabled={busy || !code.trim()}>
            <Svg d={I.plus} size={18} />
            {busy ? 'Adding…' : 'Add shipment'}
          </button>
        </form>
        {err && <p className="wbd-error">{err}</p>}

        {!wallet ? (
          <p className="wbd-muted wbd-pad">Loading…</p>
        ) : !wallet.shipments.length ? (
          <div className="wbd-empty">
            <Svg d={I.box} size={34} />
            <strong>No shipments yet</strong>
            <span>Add the tracking number from your receipt or email above.</span>
          </div>
        ) : (
          <ul className="wbd-ships">
            {wallet.shipments.map((s) => (
              <li key={s.id} className="wbd-ship">
                <div className="wbd-ship__main">
                  <div className="wbd-ship__top">
                    <span className="wbd-mono">{s.trackingNumber}</span>
                    <Badge tone={STATUS_TONE[s.status]}>{s.status}</Badge>
                  </div>
                  <span className="wbd-ship__route">
                    {s.origin} <Svg d={I.arrow} size={14} /> {s.destination}
                  </span>
                  {s.estimatedDelivery && !s.delivered && (
                    <span className="wbd-muted wbd-small">Estimated delivery {date(s.estimatedDelivery)}</span>
                  )}
                </div>
                <div className="wbd-ship__money">
                  {s.balances.length ? (
                    s.balances.map((b) => (
                      <span key={b.currency}>
                        Paid <strong>{money(b.paid, b.currency)}</strong>
                        {' · '}
                        {s.delivered ? 'available' : 'locked'}{' '}
                        <strong className={s.delivered && b.available > 0 ? 'is-ok' : ''}>
                          {money(s.delivered ? b.available : b.locked, b.currency)}
                        </strong>
                      </span>
                    ))
                  ) : (
                    <span>No payments yet</span>
                  )}
                </div>
                <div className="wbd-ship__actions">
                  <a className="wbd-btn wbd-btn--ghost wbd-btn--sm" href={`/track?code=${encodeURIComponent(s.trackingNumber)}`}>
                    Track
                  </a>
                  {s.hasPayments ? (
                    s.delivered ? (
                      s.balances.map((b) => (
                        <button
                          key={b.currency}
                          type="button"
                          className="wbd-btn wbd-btn--green wbd-btn--sm"
                          disabled={b.available <= 0}
                          onClick={() => onWithdraw({ shipment: s, balance: b })}
                          title={b.available <= 0 ? `Nothing left to withdraw in ${b.currency}` : undefined}
                        >
                          Withdraw{s.balances.length > 1 ? ` ${b.currency}` : ''}
                        </button>
                      ))
                    ) : (
                      <span className="wbd-locked" title="You can withdraw once this shipment is delivered">
                        <Svg d={I.lock} size={15} /> After delivery
                      </span>
                    )
                  ) : (
                    <button type="button" className="wbd-iconbtn" onClick={() => remove(s)} aria-label={`Remove ${s.trackingNumber}`}>
                      <Svg d={I.x} size={16} />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="wbd-how">
        <h3>How your wallet works</h3>
        <ol>
          <li>
            <strong>You pay for your shipment.</strong> Each payment is recorded here by our team.
          </li>
          <li>
            <strong>The money is held safely</strong> while your package is on its way.
          </li>
          <li>
            <strong>Once it is delivered</strong>, the balance unlocks and you can request a withdrawal.{' '}
            <button type="button" className="wbd-linkbtn" onClick={() => go('withdrawals')}>
              See your requests
            </button>
          </li>
        </ol>
      </section>
    </>
  );
}

function Payments({ wallet }) {
  if (!wallet) return <p className="wbd-muted">Loading…</p>;
  return (
    <section className="wbd-card">
      <div className="wbd-card__head">
        <div>
          <h2>Payment history</h2>
          <p>Every payment you made to {SITE}, as recorded by our team.</p>
        </div>
        <strong className="wbd-total">{moneyList(wallet.totals.paid)}</strong>
      </div>
      {!wallet.payments.length ? (
        <div className="wbd-empty">
          <Svg d={I.wallet} size={34} />
          <strong>No payments recorded yet</strong>
          <span>When you pay for a shipment, it appears here.</span>
        </div>
      ) : (
        <div className="wbd-table">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Shipment</th>
                <th>Method</th>
                <th>Reference</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {wallet.payments.map((p) => (
                <tr key={p.id}>
                  <td>{date(p.paidAt)}</td>
                  <td className="wbd-mono">{p.trackingNumber}</td>
                  <td>
                    {p.method || '—'}
                    {p.note && <span className="wbd-muted wbd-small wbd-block">{p.note}</span>}
                  </td>
                  <td className="wbd-muted">{p.reference || '—'}</td>
                  <td className="num strong">{money(p.amount, p.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Withdrawals({ wallet, reload, setFlash }) {
  if (!wallet) return <p className="wbd-muted">Loading…</p>;

  const cancel = async (w) => {
    if (!window.confirm(`Cancel your request for ${money(w.amount, w.currency)}?`)) return;
    try {
      await cancelWithdrawal(w.id);
      await reload();
      setFlash({ kind: 'ok', text: 'Your request has been cancelled.' });
    } catch (error) {
      setFlash({ kind: 'error', text: error.message });
    }
  };

  return (
    <section className="wbd-card">
      <div className="wbd-card__head">
        <div>
          <h2>Withdrawals</h2>
          <p>Request a withdrawal from a delivered shipment on the Overview tab.</p>
        </div>
      </div>
      {!wallet.withdrawals.length ? (
        <div className="wbd-empty">
          <Svg d={I.out} size={34} />
          <strong>No withdrawal requests yet</strong>
          <span>Once a shipment is delivered, use its Withdraw button.</span>
        </div>
      ) : (
        <div className="wbd-table">
          <table>
            <thead>
              <tr>
                <th>Requested</th>
                <th>Shipment</th>
                <th>Method</th>
                <th>Status</th>
                <th className="num">Amount</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {wallet.withdrawals.map((w) => {
                const [label, tone] = W_STATUS[w.status] || [w.status, 'neutral'];
                return (
                  <tr key={w.id}>
                    <td>{date(w.createdAt, true)}</td>
                    <td className="wbd-mono">{w.trackingNumber}</td>
                    <td>{w.method}</td>
                    <td>
                      <Badge tone={tone}>{label}</Badge>
                      {w.adminNote && <span className="wbd-muted wbd-small wbd-block">{w.adminNote}</span>}
                      {w.processedAt && <span className="wbd-muted wbd-small wbd-block">{date(w.processedAt)}</span>}
                    </td>
                    <td className="num strong">{money(w.amount, w.currency)}</td>
                    <td className="num">
                      {w.status === 'pending' && (
                        <button type="button" className="wbd-linkbtn" onClick={() => cancel(w)}>
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function WithdrawDialog({ shipment, balance, onClose, onDone }) {
  const [amount, setAmount] = useState(String(balance.available.toFixed(2)));
  const [method, setMethod] = useState(METHODS[0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (e) => {
    e.preventDefault();
    const value = Math.round(Number(amount) * 100) / 100;
    if (!(value > 0)) return setErr('Please enter an amount greater than zero.');
    if (value > balance.available) return setErr(`You can withdraw up to ${money(balance.available, balance.currency)} for this shipment.`);
    setBusy(true);
    setErr('');
    try {
      await requestWithdrawal({ shipmentId: shipment.id, currency: balance.currency, amount: value, method, details: details.trim() });
      await onDone();
    } catch (error) {
      setErr(error.message);
      setBusy(false);
    }
  };

  const placeholder =
    method === 'Bank transfer'
      ? 'Account holder name, bank name, account number and routing number'
      : method === 'Other'
        ? 'How and where should we send the money?'
        : `Your ${method} email, phone number or username`;

  return (
    <div className="wbd-modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="wbd-modal__box" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="wbd-wd-title">
        <div className="wbd-modal__head">
          <h2 id="wbd-wd-title">Withdraw money</h2>
          <button type="button" className="wbd-iconbtn" onClick={onClose} aria-label="Close">
            <Svg d={I.x} size={18} />
          </button>
        </div>
        <p className="wbd-muted">
          Shipment <span className="wbd-mono">{shipment.trackingNumber}</span> · available{' '}
          <strong className="is-ok">{money(balance.available, balance.currency)}</strong>
        </p>

        <label className="wbd-field">
          <span>Amount ({balance.currency})</span>
          <input type="number" min="0.01" step="0.01" max={balance.available} value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </label>
        <label className="wbd-field">
          <span>Pay me by</span>
          <select value={method} onChange={(e) => setMethod(e.target.value)}>
            {METHODS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label className="wbd-field">
          <span>Payment details</span>
          <textarea rows={3} maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} placeholder={placeholder} required />
        </label>
        {err && <p className="wbd-error">{err}</p>}
        <p className="wbd-fine">You are paid in {balance.currency}, the currency you paid in. Our team checks every request and sends the money, usually within 1–3 business days. Only you and our team can see these details.</p>
        <div className="wbd-modal__actions">
          <button type="button" className="wbd-btn wbd-btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="wbd-btn wbd-btn--green" disabled={busy}>
            {busy ? 'Sending…' : 'Request withdrawal'}
          </button>
        </div>
      </form>
    </div>
  );
}

function Profile({ user }) {
  const [form, setForm] = useState({ name: user.user_metadata?.full_name || '', phone: user.user_metadata?.phone || '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const { error } = await customerAuth.auth.updateUser({ data: { full_name: form.name.trim(), phone: form.phone.trim() } });
    setBusy(false);
    setMsg(error ? { kind: 'error', text: authMessage(error) } : { kind: 'ok', text: 'Your details have been saved.' });
  };

  const signOut = async () => {
    await customerAuth.auth.signOut();
    window.location.replace('/');
  };

  return (
    <section className="wbd-card wbd-pad">
      <h2 className="wbd-h2">Your details</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <form onSubmit={save} className="wbd-form">
        <label className="wbd-field">
          <span>Full name</span>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" required />
        </label>
        <div className="wbd-grid">
          <label className="wbd-field">
            <span>Email address</span>
            <input type="email" value={user.email} disabled />
          </label>
          <label className="wbd-field">
            <span>Phone number</span>
            <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" />
          </label>
        </div>
        <div className="wbd-actions">
          <button type="submit" className="wbd-btn" disabled={busy}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
          <a className="wbd-btn wbd-btn--ghost" href="/forgot-password">
            Change password
          </a>
          <button type="button" className="wbd-btn wbd-btn--ghost" onClick={signOut}>
            Sign out
          </button>
        </div>
      </form>
    </section>
  );
}
