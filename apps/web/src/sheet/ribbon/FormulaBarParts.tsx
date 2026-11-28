// The Name box's ⌄: the names defined in the workbook; choosing one selects its range.

import { useEditor } from '../editor.tsx';
import { goToRange, rangeOf, reachableNames } from './home/menus.tsx';
import { Icon } from './Icon.tsx';
import { Dropdown, MenuEntries, useDropdown } from './menu.tsx';

export function NameBoxList() {
  const editor = useEditor();
  const state = useDropdown();
  return (
    <>
      <button
        type="button"
        className="x-name-box-arrow"
        aria-label="Named ranges"
        aria-haspopup="menu"
        aria-expanded={state.open}
        onPointerDown={(e) => e.preventDefault()}
        onClick={(e) => {
          const box = e.currentTarget.parentElement;
          if (box !== null) state.toggle(box);
        }}
      >
        <Icon icon="chevron-down" size={12} />
      </button>
      <Dropdown state={state} label="Named ranges" className="x-name-box-menu">
        {() => {
          const names = reachableNames(editor);
          return (
            <MenuEntries
              entries={
                names.length === 0
                  ? [{ label: 'No named ranges', disabled: true }]
                  : names.map((n) => ({
                      label: n.name,
                      note: n.refersTo,
                      run: () => {
                        const range = rangeOf(editor, n.name);
                        if (range !== undefined) goToRange(editor, range);
                      },
                    }))
              }
            />
          );
        }}
      </Dropdown>
    </>
  );
}
