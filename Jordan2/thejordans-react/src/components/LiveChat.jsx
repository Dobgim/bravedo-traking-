import { useEffect, useState } from 'react';
import './liveChat.css';
import { openTawkChat, subscribeTawk } from '../lib/tawk.js';
import { isHolidaySeason } from './Holiday.jsx';

/*
 * Always-visible Live Chat launcher (hand-written).
 *
 * A round chat button above the "Track & Help" button, with a call-to-action
 * card that pops up a few seconds after the page opens, so visitors see that
 * they can message us. Everything opens the Tawk.to chat window. When the team
 * replies while the window is closed, the card comes back with the reply and
 * the button shows an unread badge. During the holiday season (see
 * isHolidaySeason) the button wears a Santa hat and the card gets snow and a
 * candy-cane trim.
 */
const DISMISS_KEY = 'wbx-chat-cta-closed';
const CTA_DELAY = 3500;

const wasDismissed = () => {
  try {
    return sessionStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
};

function ChatIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 3C6.48 3 2 6.92 2 11.75c0 2.47 1.18 4.7 3.08 6.29-.17 1.27-.73 2.5-1.63 3.47a.5.5 0 0 0 .4.84c2.06-.1 3.8-.86 5-1.73.98.23 2.04.38 3.15.38 5.52 0 10-3.92 10-8.75S17.52 3 12 3zm-4.5 10.25a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm4.5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm4.5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z"
      />
    </svg>
  );
}

function SantaHat() {
  return (
    <svg className="wbxchat__hat" viewBox="0 0 100 90" aria-hidden="true">
      <path d="M14 66 C 22 34 44 10 70 8 C 84 7 92 18 90 30 C 86 26 80 24 74 28 C 62 36 60 52 62 66 Z" fill="#d6121f" />
      <path d="M30 44 C 42 30 56 20 70 18" stroke="#ff5a63" strokeWidth="5" fill="none" strokeLinecap="round" opacity=".55" />
      <rect x="6" y="60" width="66" height="17" rx="8.5" fill="#fff" stroke="#e3e6ee" strokeWidth="1.5" />
      <circle cx="89" cy="33" r="9" fill="#fff" stroke="#e3e6ee" strokeWidth="1.5" />
    </svg>
  );
}

export default function LiveChat() {
  const xmas = isHolidaySeason();
  const [ready, setReady] = useState(false); // fades the launcher in after mount
  const [cta, setCta] = useState(false); // call-to-action card visible
  const [chatOpen, setChatOpen] = useState(false); // Tawk window maximised
  const [unread, setUnread] = useState(0);
  const [reply, setReply] = useState(null); // last reply text shown in the card
  const [status, setStatus] = useState('online');

  useEffect(() => {
    setReady(true);
    const t = wasDismissed() ? null : setTimeout(() => setCta(true), CTA_DELAY);

    const off = subscribeTawk((type, value) => {
      if (type === 'open') {
        setChatOpen(true);
        setCta(false);
        setUnread(0);
        setReply(null);
      } else if (type === 'close') {
        setChatOpen(false);
      } else if (type === 'unread') {
        setUnread(value);
      } else if (type === 'reply') {
        setReply(value || 'You have a new message from our support team.');
        setUnread((n) => Math.max(n, 1));
        setCta(true);
      } else if (type === 'status') {
        setStatus(value);
      }
    });
    return () => {
      if (t) clearTimeout(t);
      off();
    };
  }, []);

  const open = () => {
    setCta(false);
    setReply(null);
    setUnread(0);
    openTawkChat();
  };

  const dismiss = (e) => {
    e.stopPropagation();
    setCta(false);
    setReply(null);
    try {
      sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* private mode: fine, it just shows again next page */
    }
  };

  const online = status === 'online';
  const cx = (...names) => names.filter(Boolean).join(' ');

  return (
    <div
      id="wbx-chat"
      className={cx('wbxchat', ready && 'is-ready', xmas && 'is-xmas', chatOpen && 'is-chat-open')}
    >
      {/* ---------- call-to-action card ---------- */}
      <div
        className={cx('wbxchat__card', cta && 'is-shown', reply && 'is-reply')}
        role="dialog"
        aria-label="Live chat with WorldBridgeXpress"
        aria-hidden={!cta}
      >
        <div className="wbxchat__head">
          {xmas && <span className="wbxchat__snow" aria-hidden="true" />}
          <span className="wbxchat__avatar" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path
                fill="currentColor"
                d="M12 2a8 8 0 0 0-8 8v4.5A2.5 2.5 0 0 0 6.5 17H8v-6H6v-1a6 6 0 0 1 12 0v1h-2v6h2v.5a2.5 2.5 0 0 1-2.5 2.5H13a1 1 0 1 0 0 2h2.5a4.5 4.5 0 0 0 4.5-4.5V10a8 8 0 0 0-8-8z"
              />
            </svg>
            <i className={cx('wbxchat__presence', !online && 'is-away')} />
          </span>
          <span className="wbxchat__who">
            <strong>WorldBridgeXpress Support</strong>
            <span>{online ? 'Online now · replies in minutes' : 'Leave a message · we reply here soon'}</span>
          </span>
          <button
            type="button"
            className="wbxchat__x"
            onClick={dismiss}
            aria-label="Close"
            tabIndex={cta ? 0 : -1}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="wbxchat__body" aria-live="polite">
          {reply ? (
            <>
              <span className="wbxchat__label">New reply from our team</span>
              <p className="wbxchat__bubble is-agent">{reply}</p>
            </>
          ) : (
            <p className="wbxchat__bubble">
              {xmas ? 'Hi there, and happy holidays! 🎄 ' : 'Hi there! 👋 '}
              Need help tracking a parcel or booking a shipment? Send us a message and a real person will answer
              right here.
            </p>
          )}

          <button type="button" className="wbxchat__compose" onClick={open} tabIndex={cta ? 0 : -1}>
            <span>{reply ? 'Read & reply…' : 'Type your message…'}</span>
            <span className="wbxchat__send" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path fill="currentColor" d="M3.4 20.4l17.45-7.48a1 1 0 0 0 0-1.84L3.4 3.6a.99.99 0 0 0-1.39.91L2 9.12c0 .5.37.93.87.99L17 12 2.87 13.88c-.5.07-.87.5-.87 1l.01 4.61c0 .71.73 1.2 1.39.91z" />
              </svg>
            </span>
          </button>
        </div>

        {xmas && (
          <div className="wbxchat__foot" aria-hidden="true">
            ❄ Happy holidays from our support team ❄
          </div>
        )}
      </div>

      {/* ---------- round launcher ---------- */}
      <button
        type="button"
        className="wbxchat__btn"
        onClick={open}
        aria-label={unread ? `Live chat, ${unread} new message${unread > 1 ? 's' : ''}` : 'Open live chat'}
      >
        <span className="wbxchat__ring" aria-hidden="true" />
        <span className="wbxchat__core">
          <ChatIcon />
        </span>
        {xmas && <SantaHat />}
        {unread > 0 ? (
          <span className="wbxchat__badge" aria-hidden="true">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : (
          <span className={cx('wbxchat__online', !online && 'is-away')} aria-hidden="true" />
        )}
        <span className="wbxchat__tag" aria-hidden="true">
          Live chat
        </span>
      </button>
    </div>
  );
}
