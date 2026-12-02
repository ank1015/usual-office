import { useState } from 'react';

import { useEditor } from '../../sheet/editor.tsx';
import { sheetPrefix } from '../../sheet/formula/tokens.ts';
import { openDialog, RibbonDialog, RibbonField } from '../../sheet/ribbon/controls.tsx';
import type { DocFinder } from '../docState.ts';
import { typeText } from '../edits.ts';
import { OBJECT_CHARACTER } from '../model.ts';
import { cellAddressPart, cellSource, readCellValue } from './cellValues.ts';
import { insertTarget, insertionMarks } from './insertEdit.ts';

export function openCellValue() {
  const target = insertTarget();
  if (target === undefined) return;
  openDialog((close) => <CellValueDialog editor={target.finder} close={close} />);
}

function CellValueDialog({ editor, close }: { editor: DocFinder; close: () => void }) {
  const { workbook, sheet, sheets, focusGrid } = useEditor();
  const [input, setInput] = useState('');
  const ref = input.trim();
  const source = cellSource(ref, sheets);
  const valid =
    source !== undefined &&
    cellAddressPart(ref) !== undefined &&
    readCellValue(workbook, sheet, ref) !== undefined;

  function insert() {
    const target = insertTarget();
    if (!valid || target === undefined || target.finder !== editor) return;
    const { index, selection } = target;
    const edit = typeText(index, target.sheet, selection, OBJECT_CHARACTER, {
      ...insertionMarks(index, selection),
      object: { kind: 'cell', ref },
    });
    if (edit === undefined || !editor.perform(edit)) return;
    close();
    queueMicrotask(focusGrid);
  }

  return (
    <RibbonDialog
      title="Insert Cell Value"
      className="doc-insert-dialog"
      close={close}
      submit={insert}
      action="Insert"
      disabled={!valid}
    >
      <RibbonField label="Cell">
        <input
          placeholder="Sheet1!A1"
          spellCheck={false}
          value={input}
          onChange={(e) => setInput(e.currentTarget.value)}
        />
      </RibbonField>
      <RibbonField label="Sheet">
        <select
          value={source?.id ?? ''}
          onChange={(e) => {
            const picked = sheets.find((s) => s.id === e.currentTarget.value);
            if (picked !== undefined)
              setInput(`${sheetPrefix(picked.name)}${cellAddressPart(ref) ?? 'A1'}`);
          }}
        >
          <option value="" disabled>
            Choose a sheet
          </option>
          {sheets
            .filter((s) => s.kind === 'sheet')
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </select>
      </RibbonField>
    </RibbonDialog>
  );
}
