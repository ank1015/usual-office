// The list of all sheets, hidden ones too: choosing one opens it, showing it first if hidden.

import { useEditor } from '../editor.tsx';
import { MenuItem, PopupTool } from '../toolbar/tools.tsx';

export function AllSheets() {
  const editor = useEditor();
  return (
    <PopupTool label="All sheets" icon="list" caret={false} popupClassName="all-sheets">
      {({ close }) =>
        editor.sheets.map(({ id, name, hidden }) => (
          <MenuItem
            key={id}
            checked={id === editor.sheet}
            {...(hidden ? { label: `${name} (hidden)`, className: 'sheet-hidden' } : {})}
            onSelect={() => {
              close();
              if (hidden && !editor.apply({ type: 'showSheet', sheet: id })) return;
              editor.openSheet(id);
            }}
          >
            {name}
          </MenuItem>
        ))
      }
    </PopupTool>
  );
}
