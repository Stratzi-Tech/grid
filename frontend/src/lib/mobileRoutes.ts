/**
 * Routes that have a mobile layout. Everything else is desktop-only: on a phone the
 * shell hides every link to it, and this list is what the route guard checks for
 * anyone who gets there by URL (bookmark, emailed link, browser history).
 */
const MOBILE_PATTERNS: RegExp[] = [/^\/standup\/?$/, /^\/projects\/\d+\/board\/?$/];

export function isMobileAllowedPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return MOBILE_PATTERNS.some((pattern) => pattern.test(pathname));
}

/** Landing routes that are just a way into the app: send them straight to the board. */
export function isMobileLandingPath(pathname: string | null): boolean {
  return pathname === '/' || /^\/(dashboard|projects)\/?$/.test(pathname ?? '');
}

export const boardPath = (projectId: number) => `/projects/${projectId}/board`;
