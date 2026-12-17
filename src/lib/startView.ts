/**
 * Links like /?view=insights (the Monday email) open that page. The page is remembered for this
 * tab before sign-in, because the Clerk sign-in can drop the query string on its way back.
 */
const KEY = 'freightops.startView';

/** Call once at startup, before the sign-in screen. */
export function rememberStartView(): void {
  try {
    const v = new URLSearchParams(window.location.search).get('view');
    if (v) sessionStorage.setItem(KEY, v);
  } catch { /* storage blocked */ }
}

/** The page asked for in the URL, or remembered from before sign-in. */
export function requestedStartView(): string | null {
  try {
    return new URLSearchParams(window.location.search).get('view') ?? sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Forget it once it has been opened, so a refresh or a later click isn't pulled back to it. */
export function clearStartView(): void {
  try {
    sessionStorage.removeItem(KEY);
    const url = new URL(window.location.href);
    if (url.searchParams.has('view')) {
      url.searchParams.delete('view');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  } catch { /* storage blocked */ }
}
