// Number formats: currency, percent, decimal places, and the 123 menu of every format.

import type { Shortcut } from '../shortcuts.ts';
import { Tool } from './tools.tsx';

export const numberShortcuts: Shortcut[] = [];

export function NumberTools() {
  return (
    <>
      <Tool label="Format as currency">$</Tool>
      <Tool label="Format as percent" icon="pct" />
      <Tool label="Decrease decimal places">
        .0<span className="decimal-arrow">←</span>
      </Tool>
      <Tool label="Increase decimal places">
        .00<span className="decimal-arrow">→</span>
      </Tool>
      <Tool label="More formats" caret>
        123
      </Tool>
    </>
  );
}
