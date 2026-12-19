import { loginHref } from '../loginRedirect';

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

/**
 * API error handling lives here and only here. Every failed request becomes an `ApiError`
 * with a message that is safe to show a user, and (unless the caller opts out with
 * `{ silent: true }`) is toasted globally through the notifier that <ApiErrorBridge/>
 * registers. Callers still receive the throw, so they can add their own handling.
 * See "API error handling" in CLAUDE.md before adding any new request code.
 */

export type ApiErrorKind =
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'auth'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'server'
  | 'http';

export class ApiError extends Error {
  readonly status?: number;
  readonly kind: ApiErrorKind;
  /** Per-field messages for a 422, keyed by field name, so forms can mark single inputs. */
  readonly fieldErrors?: Record<string, string>;
  /** The caller opted out of the global toast. */
  readonly silent: boolean;
  /** Set once the user has been told about this error (stops the uncaught-rejection net doubling up). */
  notified = false;

  constructor(
    message: string,
    opts: { status?: number; kind: ApiErrorKind; fieldErrors?: Record<string, string>; silent?: boolean }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = opts.status;
    this.kind = opts.kind;
    this.fieldErrors = opts.fieldErrors;
    this.silent = opts.silent ?? false;
  }
}

/** `RequestInit` plus the one option this layer adds. */
export type ApiRequestInit = RequestInit & {
  /** Skip the global error toast. Use when the call shows its own inline error UI. */
  silent?: boolean;
};

/** The HTTP status of an error thrown by the api helpers, if it came from a response. */
export function apiErrorStatus(error: unknown): number | undefined {
  return (error as { status?: number } | null)?.status;
}

/**
 * The user-facing message for an error thrown by the api helpers: the backend's own words
 * (or the friendly network/timeout/5xx text). Anything else (a TypeError, a render bug) gets
 * `fallback`, never its raw message.
 */
export function apiErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (error instanceof ApiError && error.message) return error.message;
  return fallback;
}

// ---------------------------------------------------------------------------
// Global hooks, registered by <ApiErrorBridge/> (it owns the toast and the router).
// ---------------------------------------------------------------------------

let notifier: ((message: string) => void) | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setApiErrorNotifier(fn: ((message: string) => void) | null) {
  notifier = fn;
}

export function setApiUnauthorizedHandler(fn: (() => void) | null) {
  unauthorizedHandler = fn;
}

const DEDUPE_MS = 3000;
const recentMessages = new Map<string, number>();

/** Tell the user about an error once. The same message inside a short window shows once. */
export function notifyApiError(error: ApiError) {
  if (error.notified || error.kind === 'aborted') return;
  error.notified = true;
  if (!notifier) return;
  const now = Date.now();
  const last = recentMessages.get(error.message);
  if (last !== undefined && now - last < DEDUPE_MS) return;
  recentMessages.set(error.message, now);
  notifier(error.message);
}

const AUTH_PAGES = ['/login', '/signup'];
let redirectingToLogin = false;

const SESSION_EXPIRED = 'Your session has expired. Please sign in again.';

/** The session is gone: say so (once, deduped), then send the user to sign in (once). */
function handleUnauthorized(announce: boolean) {
  if (typeof window === 'undefined') return;
  if (AUTH_PAGES.some((p) => window.location.pathname.startsWith(p))) return;
  if (announce && notifier) {
    const now = Date.now();
    const last = recentMessages.get(SESSION_EXPIRED);
    if (last === undefined || now - last >= DEDUPE_MS) {
      recentMessages.set(SESSION_EXPIRED, now);
      notifier(SESSION_EXPIRED);
    }
  }
  if (redirectingToLogin) return;
  redirectingToLogin = true;
  // Several parallel calls 401 together; only the first one redirects.
  window.setTimeout(() => {
    redirectingToLogin = false;
  }, 3000);
  if (unauthorizedHandler) unauthorizedHandler();
  else window.location.assign(loginHref());
}

// ---------------------------------------------------------------------------
// Turning responses and failures into ApiError
// ---------------------------------------------------------------------------

const GENERIC_SERVER = 'Something went wrong on our side. Please try again.';

/** The field a 422 entry points at: the last string in `loc`, ignoring the `body`/`query` prefix. */
function fieldKey(loc: unknown): string | null {
  if (!Array.isArray(loc)) return null;
  const name = [...loc].reverse().find((part) => typeof part === 'string' && part !== 'body' && part !== 'query');
  return typeof name === 'string' ? name : null;
}

function humanizeField(key: string | null): string | null {
  if (!key) return null;
  const words = key.replace(/_/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : null;
}

/** FastAPI 422: `detail` is a list of `{ loc, msg, type }`. */
function parseValidation(detail: unknown[]): { message: string; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  const lines: string[] = [];
  for (const item of detail) {
    const entry = item as { loc?: unknown; msg?: unknown } | null;
    const msg = typeof entry?.msg === 'string' ? entry.msg : null;
    if (!msg) continue;
    const key = fieldKey(entry?.loc);
    if (key && !(key in fieldErrors)) fieldErrors[key] = msg;
    const label = humanizeField(key);
    lines.push(label ? `${label}: ${msg}` : msg);
  }
  if (lines.length === 0) return { message: 'Some of the information entered is not valid.', fieldErrors };
  const extra = lines.length - 1;
  return { message: extra > 0 ? `${lines[0]} (and ${extra} more)` : lines[0], fieldErrors };
}

async function errorFromResponse(res: Response, silent: boolean): Promise<ApiError> {
  const status = res.status;
  let detail: unknown;
  try {
    const data = await res.json();
    detail = data?.detail;
  } catch {
    // Body absent or not JSON (e.g. a proxy's HTML error page): fall through to the defaults.
  }

  if (status === 422 && Array.isArray(detail)) {
    const { message, fieldErrors } = parseValidation(detail);
    return new ApiError(message, { status, kind: 'validation', fieldErrors, silent });
  }

  // The backend's own words, when it gave a string (FastAPI HTTPException).
  let backendMessage: string | null = null;
  if (typeof detail === 'string' && detail.trim()) backendMessage = detail;
  else if (detail && typeof detail === 'object' && typeof (detail as { message?: unknown }).message === 'string') {
    backendMessage = (detail as { message: string }).message;
  }

  if (status === 401) {
    return new ApiError(backendMessage ?? SESSION_EXPIRED, { status, kind: 'auth', silent });
  }
  if (status === 403) {
    return new ApiError(backendMessage ?? "You don't have permission to do that.", { status, kind: 'forbidden', silent });
  }
  if (status === 404) {
    return new ApiError(backendMessage ?? "We couldn't find what you were looking for.", { status, kind: 'not_found', silent });
  }
  if (status === 409) {
    return new ApiError(backendMessage ?? 'That conflicts with the current state. Refresh and try again.', { status, kind: 'conflict', silent });
  }
  if (status >= 500) {
    // Never the backend's text for a 5xx: it can carry internals. 4xx details are authored for users.
    return new ApiError(GENERIC_SERVER, { status, kind: 'server', silent });
  }
  return new ApiError(backendMessage ?? `The request failed (error ${status}).`, { status, kind: 'http', silent });
}

function errorFromThrown(thrown: unknown, silent: boolean): ApiError {
  const name = (thrown as { name?: string } | null)?.name;
  if (name === 'AbortError') {
    // A deliberate cancel (navigated away, superseded request). Never shown.
    return new ApiError('Request cancelled.', { kind: 'aborted', silent: true });
  }
  if (name === 'TimeoutError') {
    return new ApiError('The request timed out. Please try again.', { kind: 'timeout', silent });
  }
  return new ApiError("Can't reach the server. Check your connection and try again.", { kind: 'network', silent });
}

/**
 * The one place a request is made. Returns the Response when it is OK; otherwise throws an
 * ApiError (after toasting it, unless `silent`). Use this, or the typed helpers below, for
 * every backend call; never a bare `fetch` against the API.
 *
 * `path` is an API path such as `/projects/1`; a full URL is also accepted.
 */
export async function apiFetch(path: string, init: ApiRequestInit = {}): Promise<Response> {
  const { silent = false, ...fetchInit } = init;
  const url = /^https?:\/\//.test(path) ? path : `${API_BASE_URL}${path}`;

  let res: Response;
  try {
    res = await fetch(url, fetchInit);
  } catch (thrown) {
    const error = errorFromThrown(thrown, silent);
    if (!error.silent) notifyApiError(error);
    throw error;
  }

  if (!res.ok) {
    const error = await errorFromResponse(res, silent);
    if (error.kind === 'auth') {
      // An unauthenticated probe of /auth/me (the sign-in check) is expected to 401 and
      // must not announce "session expired".
      const isSessionProbe = path.split('?')[0].endsWith('/auth/me');
      error.notified = true; // handled here; never also toast the generic message
      // `silent` does not apply: the screen is about to be replaced, so its inline UI can't explain this.
      handleUnauthorized(!isSessionProbe);
    } else if (!error.silent) {
      notifyApiError(error);
    }
    throw error;
  }

  return res;
}

function jsonInit(method: string, body: unknown, init: ApiRequestInit = {}): ApiRequestInit {
  const { headers, ...rest } = init;
  // FormData carries its own multipart boundary, so no Content-Type and no JSON.stringify.
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  return {
    method,
    credentials: 'include',
    headers: isFormData ? { ...(headers || {}) } : { 'Content-Type': 'application/json', ...(headers || {}) },
    body: isFormData ? (body as FormData) : JSON.stringify(body),
    ...rest,
  };
}

export async function apiGet<T>(path: string, init?: ApiRequestInit): Promise<T> {
  const res = await apiFetch(path, {
    ...init,
    credentials: 'include',
    // always fresh data for app screens
    cache: 'no-store',
  });
  return (await res.json()) as T;
}

export async function apiPost<TBody, TResp>(path: string, body: TBody, init?: ApiRequestInit): Promise<TResp> {
  const res = await apiFetch(path, jsonInit('POST', body, init));
  return (await res.json()) as TResp;
}

export async function apiPut<TBody, TResp>(path: string, body: TBody, init?: ApiRequestInit): Promise<TResp> {
  const res = await apiFetch(path, jsonInit('PUT', body, init));
  return (await res.json()) as TResp;
}

export async function apiPatch<TBody, TResp>(path: string, body: TBody, init?: ApiRequestInit): Promise<TResp> {
  const res = await apiFetch(path, jsonInit('PATCH', body, init));
  return (await res.json()) as TResp;
}

export async function apiDelete(path: string, init?: ApiRequestInit): Promise<void> {
  await apiFetch(path, { method: 'DELETE', credentials: 'include', ...init });
}

// API Client object for compatibility with axios-style API modules
export const apiClient = {
  async get<T>(path: string, config?: ApiRequestInit): Promise<{ data: T }> {
    const data = await apiGet<T>(path, config);
    return { data };
  },

  async post<TReq = any, TResp = any>(path: string, body?: TReq, config?: ApiRequestInit): Promise<{ data: TResp }> {
    const data = await apiPost<TReq, TResp>(path, body as TReq, config);
    return { data };
  },

  async put<TReq = any, TResp = any>(path: string, body?: TReq, config?: ApiRequestInit): Promise<{ data: TResp }> {
    const data = await apiPut<TReq, TResp>(path, body as TReq, config);
    return { data };
  },

  async patch<TReq = any, TResp = any>(path: string, body?: TReq, config?: ApiRequestInit): Promise<{ data: TResp }> {
    const data = await apiPatch<TReq, TResp>(path, body as TReq, config);
    return { data };
  },

  async delete(path: string, config?: ApiRequestInit): Promise<void> {
    await apiDelete(path, config);
  }
};
