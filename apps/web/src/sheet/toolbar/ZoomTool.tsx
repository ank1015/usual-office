// The Zoom button: it shows the scale the grid is drawn at, and its menu sets it. The zoom is
// the person's, kept while the editor is open, and not saved in the file, as in Sheets.

import { useEditor } from '../editor.tsx';
import { MenuItem, PopupTool } from './tools.tsx';

const ZOOMS = [50, 75, 90, 100, 125, 150, 200];

export function ZoomTool() {
  const { zoom, setZoom } = useEditor();
  const percent = Math.round(zoom * 100);
  return (
    <PopupTool label="Zoom" className="zoom-tool" content={`${percent}%`}>
      {({ close }) =>
        ZOOMS.map((z) => (
          <MenuItem
            key={z}
            checked={z === percent}
            onSelect={() => {
              setZoom(z / 100);
              close();
            }}
          >
            {z}%
          </MenuItem>
        ))
      }
    </PopupTool>
  );
}
