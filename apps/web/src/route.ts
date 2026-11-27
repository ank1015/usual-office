// Where the app is, in the URL's hash: `#/` for the workspace, `#/sheet/<id>` for a
// spreadsheet. A hash, so that every address is served by the same index.html, offline too.

import { useSyncExternalStore } from 'react';

export type Route = { page: 'workspace' } | { page: 'sheet'; id: string };

export function parseRoute(hash: string): Route {
  const sheet = /^#\/sheet\/([^/]+)$/.exec(hash);
  if (sheet?.[1] !== undefined) return { page: 'sheet', id: decodeURIComponent(sheet[1]) };
  return { page: 'workspace' };
}

export function hrefOf(route: Route): string {
  return route.page === 'sheet' ? `#/sheet/${encodeURIComponent(route.id)}` : '#/';
}

export function navigate(route: Route): void {
  window.location.hash = hrefOf(route);
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
