// The toolbar: its groups in order, each in its own file.

import { SheetIcon } from '../SheetIcon.tsx';
import { AlignTools } from './AlignTools.tsx';
import { CellTools } from './CellTools.tsx';
import { HistoryTools } from './HistoryTools.tsx';
import { InsertTools } from './InsertTools.tsx';
import { NumberTools } from './NumberTools.tsx';
import { TextTools } from './TextTools.tsx';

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
      <HistoryTools />
      <span className="tool-divider" />
      <NumberTools />
      <span className="tool-divider" />
      <TextTools />
      <CellTools />
      <span className="tool-divider" />
      <AlignTools />
      <span className="tool-divider" />
      <InsertTools />
      <ToolbarToggle show={false} onClick={onHide} />
    </div>
  );
}
