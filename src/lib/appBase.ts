/**
 * BrowserRouter basename for the current URL: uses the build base when the page is under it,
 * otherwise falls back to root so hash/query OAuth landings on the Site URL still render the app.
 */
export function resolveAppBasename(configuredBase: string, pathname: string): string {
  const base = String(configuredBase || '/').replace(/\/+$/, '');
  if (!base) return '/';
  const path = String(pathname || '/');
  return path === base || path.startsWith(`${base}/`) ? base : '/';
}
