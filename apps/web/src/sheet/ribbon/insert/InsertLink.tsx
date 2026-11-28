// Insert › Link: Excel's Insert Link dialog on the active cell. "Text to display" (the cell's
// text), then where it goes: an Address (a web page, a file, an email), or, with "Place in
// this document", a cell reference on a sheet of this workbook.

import type { Op } from '@usual-office/core';
import { useState } from 'react';

import { cellKey, type Editor, useEditor } from '../../editor.tsx';
import { parseSelection } from '../../gridSelection.ts';
import { isFormula } from '../../formula/tokens.ts';
import { linkLabel, placeOf, placeUrl } from '../../links/linkUrl.ts';
import { linksOf } from '../../links/links.ts';
import { openDialog, RibbonDialog, RibbonField } from '../controls.tsx';

export function openInsertLink(editor: Editor) {
  const { row, col } = editor.selection.active;
  const input = editor.view.cells.find((c) => c.row === row && c.col === col)?.input ?? '';
  const url = linksOf(editor).get(cellKey(row, col));
  openDialog((close) => (
    <InsertLink close={close} at={{ sheet: editor.sheet, row, col }} input={input} url={url} />
  ));
}

function InsertLink({
  close,
  at,
  input,
  url,
}: {
  close: () => void;
  at: { sheet: string; row: number; col: number };
  input: string;
  url: string | undefined;
}) {
  const editor = useEditor();
  const place = url === undefined ? undefined : placeOf(url);
  const formula = isFormula(input);
  const [text, setText] = useState(formula ? '' : input);
  const [inDocument, setInDocument] = useState(place !== undefined);
  const [address, setAddress] = useState(place === undefined ? (url ?? '') : '');
  const [sheet, setSheet] = useState(place?.sheet ?? editor.sheet);
  const [reference, setReference] = useState(place?.range ?? 'A1');

  function target(): string | undefined {
    if (!inDocument) return address.trim() === '' ? undefined : address.trim();
    const { rowCount, columnCount } = editor.workbook.layout(sheet);
    const range = parseSelection(reference.replaceAll('$', ''), rowCount, columnCount);
    return range === undefined ? undefined : placeUrl(sheet, range);
  }
  const link = target();

  function submit() {
    if (link === undefined) return;
    const shown =
      text.trim() === '' ? linkLabel(editor.workbook, editor.sheets, at.sheet, link) : text;
    const op: Op = {
      type: 'setLink',
      ...at,
      url: link,
      ...(formula || shown === input ? {} : { text: shown }),
    };
    if (editor.apply(op)) {
      close();
      editor.focusGrid();
    }
  }

  return (
    <RibbonDialog
      title="Insert Link"
      close={close}
      action="OK"
      submit={submit}
      disabled={link === undefined}
      className="insert-link-dialog"
    >
      <RibbonField label="Text to display">
        <input
          value={text}
          disabled={formula}
          placeholder={formula ? '<<Selection in Document>>' : ''}
          onChange={(e) => setText(e.target.value)}
        />
      </RibbonField>
      <div className="insert-tabs" role="tablist" aria-label="Link to">
        <button
          type="button"
          role="tab"
          aria-selected={!inDocument}
          onClick={() => setInDocument(false)}
        >
          Address
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={inDocument}
          onClick={() => setInDocument(true)}
        >
          Place in this document
        </button>
      </div>
      {inDocument ? (
        <div role="tabpanel" aria-label="Place in this document" className="insert-link-place">
          <RibbonField label="Type the cell reference">
            <input
              value={reference}
              spellCheck={false}
              onChange={(e) => setReference(e.target.value)}
            />
          </RibbonField>
          <p className="insert-dialog-line">Or select a place in this document</p>
          <div className="insert-listbox" role="listbox" aria-label="Sheets">
            {editor.sheets.map((s) => (
              <div
                key={s.id}
                role="option"
                tabIndex={-1}
                aria-selected={s.id === sheet}
                onClick={() => setSheet(s.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSheet(s.id);
                  }
                }}
              >
                {s.name}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div role="tabpanel" aria-label="Address">
          <RibbonField label="Address">
            <input
              value={address}
              spellCheck={false}
              placeholder="Paste or type a link"
              onChange={(e) => setAddress(e.target.value)}
            />
          </RibbonField>
        </div>
      )}
    </RibbonDialog>
  );
}
