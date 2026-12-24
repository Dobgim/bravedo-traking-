/*
 * Sign-in sessions and passwords.
 *
 * Passwords: bcrypt. Sessions: a signed token (JWT, HS256 with AUTH_SECRET)
 * in an HttpOnly cookie, so page scripts can never read it. The website
 * (customers) and the admin dashboard use separate cookies.
 */
import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';

export const COOKIE = { customer: 'wbx_session', admin: 'wbx_admin' };
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

let warned = false;
function secretKey() {
  let secret = process.env.AUTH_SECRET || '';
  if (secret.length < 32) {
    if (process.env.VERCEL) {
      throw Object.assign(new Error('AUTH_SECRET is not set (it needs at least 32 characters). Add it in Vercel → Settings → Environment Variables.'), {
        status: 503,
      });
    }
    if (!warned) {
      console.warn('[auth] AUTH_SECRET is not set: using a development-only key.');
      warned = true;
    }
    secret = 'development-only-secret-do-not-use-in-production!!';
  }
  return new TextEncoder().encode(secret);
}

export const hashPassword = (password) => bcrypt.hash(password, 10);
export const checkPassword = (password, hash) => bcrypt.compare(String(password || ''), String(hash || ''));

/** A signed session token for a user. kind: 'customer' | 'admin'. */
export async function signSession(userId, kind) {
  return new SignJWT({ kind })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secretKey());
}

/** The user id in a valid session token of that kind, or null. */
export async function readSession(token, kind) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ['HS256'] });
    return payload.kind === kind ? payload.sub : null;
  } catch {
    return null;
  }
}

export function parseCookies(header = '') {
  const out = {};
  String(header)
    .split(';')
    .forEach((part) => {
      const i = part.indexOf('=');
      if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    });
  return out;
}

export function sessionCookie(name, value, secure) {
  const attrs = [`${name}=${value ? encodeURIComponent(value) : ''}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${value ? MAX_AGE : 0}`];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

/** A random one-time token (sent by email) and the hash that is stored. */
export function newToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}
export const hashToken = (token) => createHash('sha256').update(String(token || '')).digest('hex');
