/*
 * Talks to our own Node.js API (/api/*, see server/api.js). Sign-in sessions
 * are HttpOnly cookies set by the server, so nothing secret is stored in the
 * browser.
 */
export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(method !== 'GET' ? { 'Content-Type': 'application/json', 'X-Requested-With': 'wbx' } : {}),
      },
      body: method !== 'GET' ? JSON.stringify(body ?? {}) : undefined,
    });
  } catch {
    throw new ApiError('We could not reach our server. Please check your connection and try again.', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // our API sends { error: 'text' }; Vercel's own error pages send { error: { message } }
    const ours = typeof data?.error === 'string' ? data.error : '';
    throw new ApiError(
      ours ||
        (res.status === 404 ? 'The server could not be reached (404). Please try again shortly.' : 'Something went wrong. Please try again.'),
      res.status,
      data?.code
    );
  }
  return data;
}

export const post = (path, body) => api(path, { method: 'POST', body });
