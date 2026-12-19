/**
 * Keeps the page someone was opening (a ticket link from an email, say) across sign-in:
 * the login page gets it as ?next= and goes back there once the user is signed in.
 */

/** A same-site path to return to, or null. Rejects anything a browser could read as another site (`//x`, `https://x`, backslashes, tabs). */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || /[\\\u0000-\u001f]/.test(raw)) return null;
  if (raw.startsWith('/login') || raw.startsWith('/signup')) return null;
  return raw;
}

/** `/login`, carrying the current page so sign-in can come back to it. */
export function loginHref(): string {
  if (typeof window === 'undefined') return '/login';
  const next = safeNextPath(window.location.pathname + window.location.search);
  return next && next !== '/' ? `/login?next=${encodeURIComponent(next)}` : '/login';
}

/** Where to go after signing in: the ?next= page, else the dashboard. */
export function afterLoginPath(): string {
  if (typeof window === 'undefined') return '/dashboard';
  return safeNextPath(new URLSearchParams(window.location.search).get('next')) ?? '/dashboard';
}
