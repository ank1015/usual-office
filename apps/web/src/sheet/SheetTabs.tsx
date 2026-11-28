import type { SheetInfo } from '@usual-office/core';
import { useLayoutEffect, useRef, useState } from 'react';

import { SheetIcon } from './SheetIcon.tsx';

type Props = {
  sheets: SheetInfo[];
  active: string;
  onOpen: (id: string) => void;
  onAdd: () => void;
  onRename: (id: string, name: string) => void;
  focusGrid: () => void;
};

function selectName(input: HTMLInputElement | null) {
  input?.focus();
  input?.select();
}

export function SheetTabs({ sheets, active, onOpen, onAdd, onRename, focusGrid }: Props) {
  const [renaming, setRenaming] = useState<string>();
  const strip = useRef<HTMLDivElement>(null);
  const previousCount = useRef(sheets.length);

  useLayoutEffect(() => {
    // The new tab is last. Reveal it without scrolling on workbook load.
    if (sheets.length > previousCount.current && strip.current !== null) {
      strip.current.scrollLeft = strip.current.scrollWidth;
    }
    previousCount.current = sheets.length;
  }, [sheets.length]);

  function activate(action: () => void) {
    if (renaming !== undefined) focusGrid();
    action();
  }

  return (
    <div className="sheet-bottom">
      <button
        type="button"
        className="sheet-tool"
        aria-label="Add sheet"
        onClick={() => activate(onAdd)}
      >
        <SheetIcon name="plus" />
      </button>
      <button
        type="button"
        className="sheet-tool"
        aria-label="All sheets"
        aria-disabled="true"
        disabled
      >
        <SheetIcon name="list" />
      </button>
      <div
        ref={strip}
        className="sheet-tabs"
        role="tablist"
        aria-label="Sheets"
        onMouseDown={(e) => {
          // Blurring here would replace the input with a narrower tab, moving the clicked tab
          // before it receives the click. Finish the rename in the click handler instead.
          if (renaming !== undefined && e.target instanceof HTMLButtonElement) e.preventDefault();
        }}
      >
        {sheets.map(({ id, name }) =>
          id === renaming ? (
            <input
              key={id}
              ref={selectName}
              aria-label="Sheet name"
              defaultValue={name}
              onBlur={(e) => {
                const next = e.currentTarget.value;
                setRenaming(undefined);
                if (next !== name) onRename(id, next);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || (e.key !== 'Escape' && e.key !== 'Enter')) return;
                e.preventDefault();
                // Moving focus finishes the edit through onBlur, with nothing to save on Escape.
                if (e.key === 'Escape') e.currentTarget.value = name;
                focusGrid();
              }}
            />
          ) : (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={id === active}
              onClick={() => activate(() => onOpen(id))}
              onDoubleClick={() => setRenaming(id)}
            >
              {name}
            </button>
          ),
        )}
      </div>
    </div>
  );
}
