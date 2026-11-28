// Where the app is, in the URL's hash: `#/` for the workspace, `#/sheet/<id>` for a
// spreadsheet, and `#/file/<id>` for an upload. A hash, so that every address is served by the same index.html, offline too.

import { useSyncExternalStore } from 'react';

export type Route = { page: 'workspace' } | { page: 'sheet' | 'file'; id: string };

export function parseRoute(hash: string): Route {
  const match = /^#\/(sheet|file)\/([^/]+)$/.exec(hash);
  const page = match?.[1];
  if ((page === 'sheet' || page === 'file') && match?.[2] !== undefined) {
    return { page, id: decodeURIComponent(match[2]) };
  }
  return { page: 'workspace' };
}

export function hrefOf(route: Route): string {
  return route.page === 'workspace' ? '#/' : `#/${route.page}/${encodeURIComponent(route.id)}`;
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
