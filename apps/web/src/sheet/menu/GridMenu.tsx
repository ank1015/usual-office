// The grid's right-click menu, opened where the pointer was. Its items come from the features
// that do them (clipboardItems, rowColumnItems, insertItems).

import { useLayoutEffect, useRef } from 'react';

import { useEditor } from '../editor.tsx';
import type { Shortcut } from '../shortcuts.ts';
import { SheetIcon } from '../SheetIcon.tsx';
import { MenuDivider } from '../toolbar/tools.tsx';
import { clearFormattingItems, clipboardItems, clipboardShortcuts } from './clipboardItems.ts';
import type { MenuEntry } from './entries.ts';
import { insertItems } from './insertItems.ts';
import { rowColumnItems, rowColumnShortcuts } from './rowColumnItems.ts';

export const gridMenuShortcuts: Shortcut[] = [...clipboardShortcuts, ...rowColumnShortcuts];

function Entries({ entries, close }: { entries: MenuEntry[]; close: () => void }) {
  return entries.map((entry, i) =>
    entry === 'divider' ? (
      <MenuDivider key={`divider-${i}`} />
    ) : (
      <button
        key={entry.label}
        type="button"
        role="menuitem"
        tabIndex={-1}
        aria-haspopup={entry.submenu === undefined ? undefined : 'menu'}
        aria-disabled={entry.run === undefined ? 'true' : undefined}
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => {
          if (entry.run === undefined) return;
          close();
          entry.run();
        }}
      >
        <span className="menu-text">{entry.label}</span>
        {entry.shortcut === undefined ? null : <span className="menu-key">{entry.shortcut}</span>}
        {entry.submenu === undefined ? null : (
          <span className="menu-key">
            <SheetIcon name="caret" size={10} />
          </span>
        )}
      </button>
    ),
  );
}

export function GridMenu() {
  const editor = useEditor();
  const menu = useRef<HTMLDivElement>(null);
  const at = editor.contextMenu;

  useLayoutEffect(() => {
    const el = menu.current;
    if (el === null || at === undefined) return;
    el.showPopover();
    // Kept inside the window.
    const { width, height } = el.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(at.x, innerWidth - width - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(at.y, innerHeight - height - 4))}px`;
    el.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus();
  }, [at]);

  if (at === undefined) return null;
  const close = () => {
    menu.current?.hidePopover();
    editor.setContextMenu(undefined);
    editor.focusGrid();
  };
  const sections: MenuEntry[][] = [
    clipboardItems(editor),
    rowColumnItems(editor),
    insertItems(editor),
    clearFormattingItems(editor),
  ];
  return (
    <div
      ref={menu}
      className="sheet-popup grid-menu"
      role="menu"
      aria-label="Cell actions"
      popover="auto"
      style={{ left: at.x, top: at.y }}
      onToggle={(e) => {
        if (e.newState === 'closed') {
          editor.setContextMenu(undefined);
          editor.focusGrid();
        }
      }}
      onKeyDown={(e) => {
        const items = Array.from(
          e.currentTarget.querySelectorAll<HTMLElement>(
            '[role="menuitem"]:not([aria-disabled="true"])',
          ),
        );
        const i = items.findIndex((item) => item === document.activeElement);
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const next = (i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
          items[next]?.focus();
        }
      }}
    >
      {sections.map((entries, i) => (
        <div key={i} className="menu-section">
          {i > 0 ? <MenuDivider /> : null}
          <Entries entries={entries} close={close} />
        </div>
      ))}
    </div>
  );
}
