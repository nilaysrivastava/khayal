/* Hash routing — works on S3 website hosting and survives deep-link refresh,
   because the route never reaches the server. In-page scrolling inside the
   demo uses element ids + scrollIntoView, never href="#tonight" anchors,
   so it cannot collide with these routes. */

export type Route =
  | { name: 'landing' }
  | { name: 'demo' }
  | { name: 'method' }
  | { name: 'login' }
  | { name: 'signup' }
  | { name: 'forgot' }
  | { name: 'app' }
  | { name: 'settings' }
  | { name: 'privacy' }
  | { name: 'amma'; token: string }
  | { name: 'not-found'; path: string };

const ROUTES: Record<string, Route['name']> = {
  '': 'landing',
  '/': 'landing',
  '/demo': 'demo',
  '/method': 'method',
  '/login': 'login',
  '/signup': 'signup',
  '/forgot': 'forgot',
  '/app': 'app',
  '/app/settings': 'settings',
  '/privacy': 'privacy',
};

export function parseHash(hash: string): Route {
  let path = hash.startsWith('#') ? hash.slice(1) : hash;
  const q = path.indexOf('?');
  if (q >= 0) path = path.slice(0, q);
  if (path.length > 1) path = path.replace(/\/+$/, '');
  const amma = /^\/amma\/([A-Za-z0-9_-]{4,64})$/.exec(path);
  if (amma) return { name: 'amma', token: amma[1] };
  const name = ROUTES[path];
  if (!name) return { name: 'not-found', path: path || '/' };
  return { name } as Route;
}

export function hashQuery(hash: string): URLSearchParams {
  const q = hash.indexOf('?');
  return new URLSearchParams(q >= 0 ? hash.slice(q + 1) : '');
}

export function navigate(path: string): void {
  const target = path.startsWith('#') ? path : `#${path.startsWith('/') ? path : `/${path}`}`;
  if (window.location.hash === target) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = target;
  }
}

/** Scroll to an element inside the current page without touching the hash. */
export function scrollToId(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
