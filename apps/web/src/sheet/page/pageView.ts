// How this person views a page, not what the file holds: the width it is shown at, whether its
// code is open beside it, whether it fills the window alone (`full`, View's Full Screen), and how
// many times it was reloaded (its frame starts again on each).

import { useSyncExternalStore } from 'react';

export type Device = 'desktop' | 'tablet' | 'phone';

/** The width a page is shown at, in CSS pixels; the whole width for a desktop. */
export const DEVICE_WIDTHS: Record<Device, number | undefined> = {
  desktop: undefined,
  tablet: 768,
  phone: 390,
};

type PageView = { device: Device; code: boolean; full: boolean; reloads: number };

const DEFAULTS: PageView = { device: 'desktop', code: false, full: false, reloads: 0 };
let view = DEFAULTS;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setPageView(next: Partial<PageView>) {
  view = { ...view, ...next };
  for (const listener of listeners) listener();
}

export function reloadPage() {
  setPageView({ reloads: view.reloads + 1 });
}

/** As a workbook opens. */
export function resetPageView() {
  view = DEFAULTS;
}

export function usePageView(): PageView {
  return useSyncExternalStore(subscribe, () => view);
}
