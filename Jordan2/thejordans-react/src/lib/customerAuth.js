import { useEffect, useState } from 'react';
import { api, post } from './api.js';

/*
 * Customer accounts on the website (sign up / sign in / my account), through
 * our own API (/api/auth/*). The session is an HttpOnly cookie, separate from
 * the admin dashboard's.
 *
 * The links in the emails come back to the site with a one-time token:
 *   /account?confirm_token=...       confirms the email and signs in
 *   /reset-password?reset_token=...  signs in so a new password can be chosen
 * Whichever page opens first redeems it (getSession below).
 *
 * customerAuth keeps the same calls the pages already use
 * (auth.signInWithPassword, auth.signUp, rpc, ...) and resolves to
 * { data, error } instead of throwing.
 */

let current; // undefined = not checked yet, null = signed out
let sessionPromise = null;
const listeners = new Set();

function setUser(user, event) {
  current = user || null;
  const session = current ? { user: current } : null;
  listeners.forEach((fn) => {
    try {
      fn(event, session);
    } catch {
      /* a listener's own error */
    }
  });
}

const wrap = async (fn) => {
  try {
    return { data: await fn(), error: null };
  } catch (error) {
    return { data: null, error };
  }
};

/** Redeems a token from an email link (once), removing it from the address bar. */
async function redeemLinkToken() {
  const url = new URL(window.location.href);
  const confirm = url.searchParams.get('confirm_token');
  const reset = url.searchParams.get('reset_token');
  if (!confirm && !reset) return null;
  url.searchParams.delete('confirm_token');
  url.searchParams.delete('reset_token');
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  try {
    const res = confirm ? await post('auth/confirm', { token: confirm }) : await post('auth/recover', { token: reset });
    return res.user || null;
  } catch (err) {
    linkError = err.message;
    return null;
  }
}
let linkError = '';
/** The problem with an expired or used email link, if there was one. */
export const lastLinkError = () => linkError;

function getSession() {
  sessionPromise ??= (async () => {
    const fromLink = await redeemLinkToken();
    if (fromLink) return fromLink;
    const res = await api('auth/me').catch(() => ({ user: null }));
    return res.user || null;
  })().then((user) => {
    setUser(user, user ? 'SIGNED_IN' : 'INITIAL_SESSION');
    return user;
  });
  return sessionPromise.then((user) => ({ data: { session: user ? { user } : null }, error: null }));
}

const signedIn = (user, event = 'SIGNED_IN') => {
  sessionPromise = Promise.resolve(user || null);
  setUser(user, event);
};

export const customerAuth = {
  auth: {
    getSession,
    onAuthStateChange(fn) {
      listeners.add(fn);
      if (current !== undefined) queueMicrotask(() => fn('INITIAL_SESSION', current ? { user: current } : null));
      else getSession();
      return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } };
    },
    signInWithPassword: ({ email, password }) =>
      wrap(async () => {
        const res = await post('auth/login', { email, password });
        signedIn(res.user);
        return { user: res.user, session: { user: res.user } };
      }),
    /** { data: { user, session } }: session is set when the account is ready straight away. */
    signUp: ({ email, password, options = {} }) =>
      wrap(async () => {
        const res = await post('auth/signup', {
          email,
          password,
          name: options.data?.full_name,
          phone: options.data?.phone,
          next: options.next,
        });
        if (res.session) signedIn(res.user);
        return { user: res.user, session: res.session ? { user: res.user } : null };
      }),
    resend: ({ email, options = {} }) => wrap(() => post('auth/resend', { email, next: options.next })),
    resetPasswordForEmail: (email) => wrap(() => post('auth/forgot', { email })),
    updateUser: (changes) =>
      wrap(async () => {
        const res = await post('auth/update', changes);
        signedIn(res.user, 'USER_UPDATED');
        return { user: res.user };
      }),
    signOut: () =>
      wrap(async () => {
        await post('auth/logout');
        signedIn(null, 'SIGNED_OUT');
      }),
  },
  /** The signed-in customer's wallet functions (server/api.js → WALLET). */
  rpc: (fn, args = {}) => wrap(() => post(`rpc/${fn}`, args)),
};

/** { user, loading } for the signed-in customer, kept up to date. */
export function useCustomer() {
  const [state, setState] = useState(() => ({ user: current || null, loading: current === undefined }));
  useEffect(() => {
    let active = true;
    customerAuth.auth.getSession().then(({ data }) => active && setState({ user: data.session?.user || null, loading: false }));
    const { data } = customerAuth.auth.onAuthStateChange((_event, session) => {
      if (active) setState({ user: session?.user || null, loading: false });
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);
  return state;
}

/** A safe in-site path from ?next= (never another website). */
export function nextPath(fallback = '/account') {
  const next = new URLSearchParams(window.location.search).get('next') || '';
  return next.startsWith('/') && !next.startsWith('//') ? next : fallback;
}

/** Friendly wording for sign-in errors. */
export function authMessage(error) {
  const m = String(error?.message || error || '');
  if (/invalid login credentials/i.test(m)) return 'The email or password is incorrect.';
  if (/email not confirmed/i.test(m)) return 'Please confirm your email address first — check your inbox for the confirmation email.';
  if (/already registered|already been registered/i.test(m)) return 'An account with this email already exists. Please sign in.';
  if (/rate limit|too many/i.test(m)) return 'Too many attempts. Please wait a few minutes and try again.';
  if (/password should be|at least/i.test(m)) return 'Please choose a password with at least 8 characters.';
  if (/network|fetch|reach our server/i.test(m)) return 'We could not reach our server. Please check your connection and try again.';
  return m || 'Something went wrong. Please try again.';
}
