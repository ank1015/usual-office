// Which chart is selected (at most one), kept outside React like the open panel (`panels.ts`):
// the chart's frame, the toolbar's Insert chart and the chart editor all read and set it.

import { useSyncExternalStore } from 'react';

import { closePanel, openPanel, type Panel } from '../panels.ts';

let selected: string | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function selectChart(id: string | undefined) {
  if (selected === id) return;
  selected = id;
  for (const listener of listeners) listener();
}

export function selectedChart() {
  return selected;
}

export function useSelectedChart(): string | undefined {
  return useSyncExternalStore(subscribe, () => selected);
}

/** Opens the chart editor on a chart. */
export function editChart(id: string) {
  selectChart(id);
  openPanel('chart');
}

/** Deselects the chart, closing its editor, as clicking anywhere else does in Sheets. */
export function leaveChart(panel: Panel | undefined) {
  selectChart(undefined);
  if (panel === 'chart') closePanel();
}

/** What belongs to charts (frames, their menus, the editor): pressing there keeps the chart. */
export const CHART_UI = 'data-chart-ui';
