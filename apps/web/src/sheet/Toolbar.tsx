import type { ReactNode } from 'react';

import { SheetIcon, type SheetIconName } from './SheetIcon.tsx';

function DisabledTool({
  label,
  icon,
  children,
  caret,
  pressed,
  className,
}: {
  label: string;
  icon?: SheetIconName;
  children?: ReactNode;
  caret?: boolean;
  pressed?: false;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={className === undefined ? 'sheet-tool' : `sheet-tool ${className}`}
      aria-label={label}
      aria-pressed={pressed}
      aria-disabled="true"
      disabled
      // Disabled controls still blur the current input on pointer down unless prevented.
      onPointerDown={(e) => e.preventDefault()}
    >
      {icon === undefined ? null : <SheetIcon name={icon} />}
      {children}
      {caret ? <SheetIcon name="caret" size={10} /> : null}
    </button>
  );
}

export function ToolbarToggle({ show, onClick }: { show: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="sheet-tool toolbar-toggle"
      aria-label={show ? 'Show the toolbar' : 'Hide the toolbar'}
      onClick={onClick}
    >
      <SheetIcon name="chev-up" />
    </button>
  );
}

export function Toolbar({ onHide }: { onHide: () => void }) {
  return (
    <div className="formatting-toolbar" role="toolbar" aria-label="Formatting">
      <DisabledTool label="Search" icon="search" />
      <DisabledTool label="Undo" icon="undo" />
      <DisabledTool label="Redo" icon="redo" />
      <DisabledTool label="Print" icon="print" />
      <DisabledTool label="Paint format" icon="paint" />
      <DisabledTool label="Zoom" className="zoom-tool" caret>
        100%
      </DisabledTool>
      <span className="tool-divider" />
      <DisabledTool label="Format as currency">$</DisabledTool>
      <DisabledTool label="Format as percent" icon="pct" />
      <DisabledTool label="Decrease decimal places">
        .0<span className="decimal-arrow">←</span>
      </DisabledTool>
      <DisabledTool label="Increase decimal places">
        .00<span className="decimal-arrow">→</span>
      </DisabledTool>
      <DisabledTool label="More formats" caret>
        123
      </DisabledTool>
      <span className="tool-divider" />
      <DisabledTool label="Font" className="font-tool" caret>
        Inter
      </DisabledTool>
      <span className="tool-divider" />
      <div className="font-size-tools" role="group" aria-label="Font size">
        <DisabledTool label="Decrease font size" icon="minus" />
        <input
          aria-label="Font size"
          aria-disabled="true"
          value="10"
          disabled
          onPointerDown={(e) => e.preventDefault()}
        />
        <DisabledTool label="Increase font size" icon="plus" />
      </div>
      <span className="tool-divider" />
      <DisabledTool label="Bold" icon="bold" pressed={false} />
      <DisabledTool label="Italic" icon="italic" pressed={false} />
      <DisabledTool label="Strikethrough" icon="strike" pressed={false} />
      <DisabledTool label="Text color" icon="textcolor" className="text-color-tool" />
      <span className="tool-divider" />
      <DisabledTool label="Fill color" icon="fill" className="fill-color-tool" />
      <DisabledTool label="Borders" icon="borders" />
      <DisabledTool label="Merge cells" icon="merge" caret />
      <span className="tool-divider" />
      <DisabledTool label="Horizontal align" icon="align-left" caret />
      <DisabledTool label="Vertical align" icon="valign" caret />
      <DisabledTool label="Text wrapping" icon="overflow" caret />
      <DisabledTool label="Text rotation" icon="rotate" caret />
      <span className="tool-divider" />
      <DisabledTool label="Insert link" icon="link" />
      <DisabledTool label="Insert comment" icon="comment" />
      <DisabledTool label="Insert chart" icon="chart" />
      <DisabledTool label="Create a filter" icon="filter" />
      <DisabledTool label="Convert to table" icon="table" />
      <DisabledTool label="Functions" icon="sigma" caret />
      <ToolbarToggle show={false} onClick={onHide} />
    </div>
  );
}
