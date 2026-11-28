import type { SheetInfo } from '@usual-office/core';
import { useState } from 'react';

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

  function activate(action: () => void) {
    if (renaming !== undefined) focusGrid();
    action();
  }

  return (
    <div
      className="sheet-tabs"
      role="tablist"
      aria-label="Sheets"
      onMouseDown={(e) => {
        // Blurring here would replace the input with a narrower tab, moving the button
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
      <button
        type="button"
        className="add-sheet"
        aria-label="Add sheet"
        onClick={() => activate(onAdd)}
      >
        +
      </button>
    </div>
  );
}
