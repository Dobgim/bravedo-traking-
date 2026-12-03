import { useEffect, useRef, useState } from 'react';
import './holidayWelcome.css';

/*
 * Christmas welcome pop-up (hand-written): shown once per visit, a moment after
 * the page opens, during the holiday season only (see isHolidaySeason). A lit
 * Christmas tree with presents and a delivery truck, a short holiday-shipping
 * message and a tracking box. Escape, the close button, the backdrop or
 * "Continue to website" closes it; it does not come back in the same visit.
 */
const SEEN_KEY = 'wbx-xmas-welcome-seen';

function seen() {
  try {
    return sessionStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}
function markSeen() {
  try {
    sessionStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* private mode: it simply may show again */
  }
}

// [cx, cy, colour] of the lights on the tree
const LIGHTS = [
  [100, 62, '#ffd23f'], [88, 80, '#fe000b'], [113, 86, '#4fc3ff'],
  [78, 104, '#ffd23f'], [100, 108, '#ff7ad9'], [124, 112, '#fe000b'],
  [70, 132, '#4fc3ff'], [92, 138, '#ffd23f'], [116, 136, '#fe000b'], [136, 140, '#ffd23f'],
  [62, 162, '#fe000b'], [84, 168, '#ff7ad9'], [108, 166, '#4fc3ff'], [132, 170, '#ffd23f'], [148, 164, '#fe000b'],
];

const TREE = (
  <svg className="xw-tree" viewBox="0 0 200 240" aria-hidden="true">
    {/* glow behind the tree */}
    <circle cx="100" cy="118" r="92" fill="url(#xw-glow)" />
    <defs>
      <radialGradient id="xw-glow">
        <stop offset="0" stopColor="#ffd23f" stopOpacity=".35" />
        <stop offset="1" stopColor="#ffd23f" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="xw-pine" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stopColor="#2fae63" />
        <stop offset="1" stopColor="#11663a" />
      </linearGradient>
    </defs>
    {/* trunk */}
    <rect x="91" y="188" width="18" height="20" rx="2" fill="#7a4a24" />
    {/* three tiers */}
    <path d="M100 40 L140 100 H122 L156 150 H134 L168 196 H32 L66 150 H44 L78 100 H60 Z" fill="url(#xw-pine)" />
    {/* garland swoops */}
    <path d="M74 98 Q100 112 126 98" stroke="#ffd23f" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    <path d="M58 148 Q100 168 142 148" stroke="#ffd23f" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    <path d="M44 192 Q100 212 156 192" stroke="#ffd23f" strokeWidth="2.4" fill="none" strokeLinecap="round" opacity=".7" />
    {/* lights */}
    {LIGHTS.map(([cx, cy, c], i) => (
      <circle key={i} className="xw-light" cx={cx} cy={cy} r="4" fill={c} style={{ animationDelay: `${(i % 5) * 0.32}s` }} />
    ))}
    {/* star */}
    <path
      className="xw-star"
      d="M100 14 l6.5 13.2 14.5 2.1-10.5 10.2 2.5 14.5L100 47.2 87 54l2.5-14.5L79 29.3l14.5-2.1z"
      fill="#ffd23f"
    />
    {/* presents */}
    <g>
      <rect x="40" y="196" width="34" height="30" rx="3" fill="#fe000b" />
      <rect x="54" y="196" width="6" height="30" fill="#ffd23f" />
      <rect x="40" y="206" width="34" height="5" fill="#ffd23f" />
      <rect x="128" y="200" width="30" height="26" rx="3" fill="#2f6fde" />
      <rect x="140" y="200" width="6" height="26" fill="#fff" />
      <rect x="128" y="209" width="30" height="5" fill="#fff" />
      <rect x="78" y="206" width="26" height="20" rx="3" fill="#ffd23f" />
      <rect x="88" y="206" width="5" height="20" fill="#fe000b" />
    </g>
  </svg>
);

const TRUCK = (
  <svg className="xw-truck" viewBox="0 0 120 56" aria-hidden="true">
    <rect x="2" y="8" width="70" height="34" rx="4" fill="#fff" />
    <text x="37" y="30" textAnchor="middle" fontSize="11" fontWeight="800" fill="#11194e" fontFamily="Segoe UI, Arial, sans-serif">WBX</text>
    <path d="M74 18h22l14 14v10H74z" fill="#fe000b" />
    <path d="M80 22h14l9 9H80z" fill="#cfe6ff" />
    <circle cx="22" cy="46" r="7" fill="#11194e" stroke="#fff" strokeWidth="3" />
    <circle cx="92" cy="46" r="7" fill="#11194e" stroke="#fff" strokeWidth="3" />
    {/* little santa hat on the cab */}
    <path d="M84 18 Q92 2 104 10 L98 18z" fill="#fe000b" />
    <circle cx="105" cy="10" r="3" fill="#fff" />
    <rect x="82" y="16" width="18" height="4" rx="2" fill="#fff" />
  </svg>
);

export default function HolidayWelcome() {
  const [open, setOpen] = useState(false);
  const input = useRef(null);

  useEffect(() => {
    if (seen()) return undefined;
    // not on a tracking result someone opened from an email or QR code
    const params = new URLSearchParams(window.location.search);
    if (params.get('code') || params.get('tracking')) return undefined;
    const t = setTimeout(() => setOpen(true), 1200);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    markSeen();
    // the cookie bar waits until this pop-up is closed (CookieConsent.jsx)
    window.__wbxWelcomeOpen = true;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    // no auto-focus on touch screens (it would pop the keyboard up)
    const touch = window.matchMedia?.('(pointer: coarse)').matches;
    const focus = touch ? 0 : setTimeout(() => input.current?.focus({ preventScroll: true }), 350);
    return () => {
      document.removeEventListener('keydown', onKey);
      clearTimeout(focus);
      window.__wbxWelcomeOpen = false;
      window.dispatchEvent(new Event('wbx:welcome-closed'));
    };
  }, [open]);

  if (!open) return null;
  const close = () => setOpen(false);

  return (
    <div className="xw-backdrop" onClick={close}>
      <div
        className="xw-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="xw-title"
        aria-describedby="xw-text"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="xw-close" onClick={close} aria-label="Close">
          ×
        </button>

        <div className="xw-art">
          <span className="xw-flake" style={{ left: '12%', animationDelay: '0s' }} />
          <span className="xw-flake" style={{ left: '34%', animationDelay: '1.4s' }} />
          <span className="xw-flake" style={{ left: '58%', animationDelay: '.6s' }} />
          <span className="xw-flake" style={{ left: '80%', animationDelay: '2.1s' }} />
          {TREE}
          {TRUCK}
          <div className="xw-ground" />
        </div>

        <div className="xw-body">
          <span className="xw-pill">
            <i /> Christmas shipping season
          </span>
          <h2 id="xw-title">
            Home for Christmas — <span>safe, fast &amp; tracked</span>
          </h2>
          <p id="xw-text">
            December is our busiest month. Ship with WorldBridgeXpress and follow every gift live on the map, from
            pickup to the doorstep, so it arrives before the big day.
          </p>

          <form className="xw-track" method="GET" action="/track">
            <label htmlFor="xw-code" className="xw-sr">
              Tracking number
            </label>
            <input
              ref={input}
              id="xw-code"
              type="text"
              name="code"
              placeholder="Your tracking number"
              autoComplete="off"
              required
            />
            <button type="submit">Track now</button>
          </form>

          <ul className="xw-perks">
            <li>Live map tracking</li>
            <li>Email updates at every step</li>
            <li>Book early for on-time delivery</li>
          </ul>

          <div className="xw-actions">
            <a href="/contact" className="xw-link">
              Book a holiday shipment →
            </a>
            <button type="button" className="xw-skip" onClick={close}>
              Continue to website
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
