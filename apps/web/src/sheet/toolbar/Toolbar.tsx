import { useEditor } from '../editor.tsx';
import { RibbonGroup } from '../ribbon/controls.tsx';
import { AlignTools } from './AlignTools.tsx';
import { CellTools } from './CellTools.tsx';
import { HistoryTools } from './HistoryTools.tsx';
import { HomeStyles, HomeEditing, HomeClipboard, ExtraFont } from './HomeTools.tsx';
import { InsertTools } from './InsertTools.tsx';
import { NumberTools } from './NumberTools.tsx';
import { TextTools } from './TextTools.tsx';
import { Tool } from './tools.tsx';
import { activeFormat, formatSelection } from './actions.ts';

export function HomeToolbar() {
  const editor = useEditor();
  const format = activeFormat(editor);
  const indent = format.indent ?? 0;
  return (
    <>
      <RibbonGroup label="Quick access" width={146}>
        <HistoryTools />
      </RibbonGroup>
      <RibbonGroup label="Clipboard" width={111}>
        <HomeClipboard />
      </RibbonGroup>
      <RibbonGroup label="Font" width={260}>
        <TextTools />
        <ExtraFont />
      </RibbonGroup>
      <RibbonGroup label="Alignment" width={175}>
        <AlignTools />
        <Tool
          label="Decrease indent"
          className="ribbon-label"
          disabled={indent === 0}
          onClick={() => formatSelection(editor, { indent: Math.max(0, indent - 1) })}
        >
          − indent
        </Tool>
        <Tool
          label="Increase indent"
          className="ribbon-label"
          disabled={indent >= 15}
          onClick={() => formatSelection(editor, { indent: Math.min(15, indent + 1) })}
        >
          + indent
        </Tool>
      </RibbonGroup>
      <RibbonGroup label="Number" width={125}>
        <NumberTools />
      </RibbonGroup>
      <RibbonGroup label="Styles" width={225}>
        <HomeStyles />
      </RibbonGroup>
      <RibbonGroup label="Cells" width={168}>
        <CellTools />
        <HomeEditing />
      </RibbonGroup>
      <RibbonGroup label="Common commands" width={144}>
        <InsertTools />
      </RibbonGroup>
    </>
  );
}
