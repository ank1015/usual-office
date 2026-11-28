// A right-click menu for an object on the sheet (a shape, a picture, a slicer, a PivotTable),
// in Excel's menu style, opened at the pointer.

import { useRef } from 'react';
import { createPortal } from 'react-dom';

import { Dropdown, type MenuEntry, MenuEntries, useDropdown } from '../menu.tsx';

export function useObjectMenu() {
  const state = useDropdown();
  // What the menu is placed under: a point, moved to the pointer when it opens. Outside the
  // object, which may be turned: in the page, it is where the pointer is.
  const anchor = useRef<HTMLSpanElement>(null);
  return {
    state,
    anchor,
    open: (x: number, y: number) => {
      const el = anchor.current;
      if (el === null) return;
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      state.show(el);
    },
  };
}

export function ObjectMenu({
  menu,
  label,
  entries,
}: {
  menu: ReturnType<typeof useObjectMenu>;
  label: string;
  entries: () => MenuEntry[];
}) {
  return (
    <>
      {createPortal(<span ref={menu.anchor} className="insert-menu-anchor" />, document.body)}
      <Dropdown state={menu.state} label={label}>
        {() => <MenuEntries entries={entries()} />}
      </Dropdown>
    </>
  );
}
