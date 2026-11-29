// Excel's toasts: a short note at the bottom of the window that something is under way or done
// ("Downloading…"), gone after a few seconds. One at a time; kept outside React, as `panels.ts`
// is, so that menus and commands can show one.

import { useEffect, useSyncExternalStore } from 'react';

/** How long a toast stays. */
const SHOWN_MS = 4000;

type Toast = { text: string; key: number };

let toast: Toast | undefined;
let shown = 0;
const listeners = new Set<() => void>();

function set(next: Toast | undefined) {
  toast = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function showToast(text: string) {
  set({ text, key: ++shown });
}

/** Shows the toast. Rendered once, in the editor; leaving the editor drops it. */
export function Toasts() {
  const current = useSyncExternalStore(subscribe, () => toast);
  useEffect(() => () => set(undefined), []);
  useEffect(() => {
    if (current === undefined) return;
    const timer = setTimeout(() => {
      if (toast === current) set(undefined);
    }, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [current]);
  if (current === undefined) return null;
  // An alert, not a status: the page's status is whether the file is saved.
  return (
    <div key={current.key} className="x-toast" role="alert">
      {current.text}
    </div>
  );
}
