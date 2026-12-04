// Tawk.to live chat. The script loads once on the public website, a few
// seconds after the page (so it never slows the first view down). Tawk's own
// floating bubble stays hidden: the chat opens from our own Live Chat launcher
// (LiveChat.jsx) or from "Live Chat" in the Track & Help widget, and hides
// again when the visitor minimises it. Replies from the team that arrive while
// the window is closed are passed to the launcher (subscribe below), which
// shows them with an unread badge.
import { allowed } from './consent.js';

const PROPERTY = '6b0e94e7e2258aa1a44573b2/default';
const TAWK_SRC = `https://embed.tawk.to/${PROPERTY}`;
export const TAWK_DIRECT_LINK = `https://tawk.to/chat/${PROPERTY}`;

let pendingOpen = false;

// ---- tiny event hub for the launcher ----
// events: 'open' | 'close' | 'unread' (count) | 'reply' (text) | 'status' ('online' | 'away' | 'offline')
const listeners = new Set();
const emit = (type, value) => listeners.forEach((fn) => fn(type, value));
export function subscribeTawk(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const textOf = (message) => {
  if (!message) return '';
  if (typeof message === 'string') return message;
  return message.message || message.text || message.msg || '';
};

export function loadTawk() {
  if (typeof window === 'undefined' || window.Tawk_API?.__wbx) return;
  // the visitor switched off functional cookies: no chat script
  if (!allowed('functional')) return;
  const api = (window.Tawk_API = window.Tawk_API || {});
  api.__wbx = true;
  window.Tawk_LoadStart = new Date();

  api.onLoad = () => {
    emit('status', api.getStatus?.() || 'online');
    if (pendingOpen) {
      pendingOpen = false;
      api.showWidget?.();
      api.maximize?.();
    } else {
      api.hideWidget?.();
    }
  };
  api.onStatusChange = (status) => emit('status', status);
  api.onChatMaximized = () => emit('open');
  // closing the chat window hides Tawk's bubble again: our launcher takes over
  api.onChatMinimized = () => {
    api.hideWidget?.();
    emit('close');
  };
  api.onChatHidden = () => emit('close');
  // a reply from the team while the window is closed: the launcher shows it
  api.onChatMessageAgent = (message) => {
    const open = api.isChatMaximized?.();
    if (!open) emit('reply', textOf(message));
  };
  api.onUnreadCountChanged = (count) => emit('unread', Number(count) || 0);

  const s1 = document.createElement('script');
  s1.async = true;
  s1.src = TAWK_SRC;
  s1.charset = 'UTF-8';
  s1.setAttribute('crossorigin', '*');
  const s0 = document.getElementsByTagName('script')[0];
  s0.parentNode.insertBefore(s1, s0);
}

/** Opens the chat window; waits for the script if it is still loading. */
export function openTawkChat() {
  const api = window.Tawk_API;
  if (api && typeof api.maximize === 'function') {
    api.showWidget?.();
    api.maximize();
    return;
  }
  if (!allowed('functional')) {
    window.open(TAWK_DIRECT_LINK, '_blank', 'noopener');
    return;
  }
  pendingOpen = true;
  loadTawk();
  // script blocked (ad blocker / slow network): open the hosted chat page instead
  setTimeout(() => {
    if (pendingOpen) {
      pendingOpen = false;
      window.open(TAWK_DIRECT_LINK, '_blank', 'noopener');
    }
  }, 8000);
}
