// The insert link box (Ctrl+K), by the cell as in Sheets: the cell's text, and what it links to
// (an address, a sheet of this spreadsheet, or a range picked on the grid), then Apply.

import type { Op } from '@usual-office/core';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';

import { cellKey, useEditor } from '../editor.tsx';
import { isFormula } from '../formula/tokens.ts';
import { contains, type Selection } from '../gridSelection.ts';
import { SheetIcon } from '../SheetIcon.tsx';
import { LinkIcon } from './icons.tsx';
import { linkLabel, placeFromText, placeUrl, rangeText } from './linkUrl.ts';
import { type Cell, closeLinkBox, isOneCell, linksOf } from './links.ts';
import { useCellAnchor } from './useCellAnchor.ts';

type Suggestion = { kind: 'sheet'; id: string; name: string } | { kind: 'range' };

const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();

/** Made afresh on each opening, on the cell `at` (the active cell then). */
export function LinkBox({ at }: { at: Cell }) {
  const editor = useEditor();
  const { workbook, sheets } = editor;
  const [start] = useState(() => {
    const input = editor.view.cells.find((c) => c.row === at.row && c.col === at.col)?.input ?? '';
    const url = linksOf(editor, at.sheet).get(cellKey(at.row, at.col));
    const one = isOneCell(editor.selection, editor.view.merges);
    // Several cells are each linked, keeping their text; a formula keeps its own.
    return { input, url, selection: editor.selection, one, hasText: one && !isFormula(input) };
  });
  const [text, setText] = useState(start.input);
  const [typed, setTyped] = useState(start.url?.startsWith('#') === false ? start.url : '');
  /** A place in this workbook, chosen: shown by its name in place of the address field. */
  const [place, setPlace] = useState(start.url?.startsWith('#') ? start.url : undefined);
  const [suggesting, setSuggesting] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [picking, setPicking] = useState(false);
  /** The range typed in the picker, until the selection changes. */
  const [pickDraft, setPickDraft] = useState<{ text: string; selection: Selection }>();
  const box = useCellAnchor<HTMLDivElement>(at, editor.sheet, picking ? 'corner' : 'cell-or-grid');
  const applyButton = useRef<HTMLButtonElement>(null);
  /** Counts the times the keyboard is to go to Apply, once it is enabled. */
  const [toApply, setToApply] = useState(0);
  const url = place ?? typed.trim();

  const query = typed.trim().toLowerCase();
  const suggestions: Suggestion[] =
    place !== undefined
      ? []
      : [
          ...sheets
            .filter((s) => s.name.toLowerCase().includes(query))
            .map((s): Suggestion => ({ kind: 'sheet', id: s.id, name: s.name })),
          ...(query === '' ? [{ kind: 'range' } as const] : []),
        ];
  const listShown = suggesting && suggestions.length > 0;

  useEffect(() => {
    if (toApply > 0) applyButton.current?.focus();
  }, [toApply]);

  // A press outside the box closes it, but for picking a range on the grid.
  useEffect(() => {
    if (picking) return;
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && box.current?.contains(e.target)) return;
      closeLinkBox();
      editor.focusGrid();
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [picking, box, editor]);

  function close() {
    closeLinkBox();
    editor.focusGrid();
  }

  function apply() {
    if (url === '') return;
    const label = linkLabel(workbook, sheets, at.sheet, url);
    const ops: Op[] = [];
    const link = { type: 'setLink', sheet: at.sheet, url } as const;
    if (start.one) {
      // Blank text is the link's own name, as in Sheets; unchanged text is left as it is.
      let given: string | undefined = start.hasText ? text : start.input;
      if (given.trim() === '') given = label;
      if (given === start.input) given = undefined;
      ops.push({
        ...link,
        row: at.row,
        col: at.col,
        ...(given === undefined ? {} : { text: given }),
      });
    } else {
      const ranges = [...start.selection.prior, start.selection.last];
      const filled = editor.view.cells.filter(
        (c) => c.input !== '' && ranges.some((r) => contains(r, c.row, c.col)),
      );
      if (filled.length === 0) ops.push({ ...link, row: at.row, col: at.col, text: label });
      for (const c of filled) ops.push({ ...link, row: c.row, col: c.col });
    }
    if (editor.apply(ops)) close();
  }

  function choose(s: Suggestion) {
    setSuggesting(false);
    setHighlight(-1);
    if (s.kind === 'range') {
      setPicking(true);
      return;
    }
    setPlace(placeUrl(s.id));
    setTyped('');
    setToApply((n) => n + 1);
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (listShown) setSuggesting(false);
      else close();
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      const chosen = listShown ? suggestions[highlight] : undefined;
      if (chosen !== undefined) choose(chosen);
      else apply();
    }
  }

  function onLinkKey(e: KeyboardEvent<HTMLInputElement>) {
    if (!listShown || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const n = suggestions.length;
    setHighlight((i) => (e.key === 'ArrowDown' ? (i + 1) % n : (i + n - 1 + (i < 0 ? 1 : 0)) % n));
  }

  if (picking) {
    const open = sheets.find((s) => s.id === editor.sheet);
    const { rowCount, columnCount } = editor.view.layout;
    const shown =
      pickDraft?.selection === editor.selection
        ? pickDraft.text
        : rangeText(open?.name ?? '', editor.selection.last, rowCount, columnCount);
    const picked = placeFromText(workbook, sheets, editor.sheet, shown);
    const back = (chosen: string | undefined) => {
      if (chosen !== undefined) {
        setPlace(chosen);
        setTyped('');
      }
      setPicking(false);
      setPickDraft(undefined);
      // Back to the cell being linked, as it was selected.
      if (editor.sheet !== at.sheet) editor.openSheet(at.sheet);
      editor.setSelection(start.selection);
    };
    return (
      <div
        ref={box}
        className="link-box link-picker"
        role="dialog"
        aria-label="Select a range of cells to link"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            back(undefined);
          } else if (e.key === 'Enter' && picked !== undefined) {
            e.preventDefault();
            back(picked);
          }
        }}
      >
        <div className="link-picker-head">Select a range of cells to link</div>
        <div className="link-field" aria-invalid={picked === undefined}>
          <LinkIcon name="range" />
          <input
            aria-label="Range"
            // The keyboard comes here when picking starts, and back to the box after.
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            spellCheck={false}
            value={shown}
            onChange={(e) =>
              setPickDraft({ text: e.currentTarget.value, selection: editor.selection })
            }
          />
        </div>
        <div className="link-actions">
          <button type="button" onPointerDown={keepFocus} onClick={() => back(undefined)}>
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            disabled={picked === undefined}
            onPointerDown={keepFocus}
            onClick={() => back(picked)}
          >
            OK
          </button>
        </div>
      </div>
    );
  }

  const placeLabel = place === undefined ? '' : linkLabel(workbook, sheets, at.sheet, place);
  return (
    <div
      ref={box}
      className="link-box"
      role="dialog"
      aria-label={start.url === undefined ? 'Insert link' : 'Edit link'}
      onKeyDown={onKey}
    >
      {start.hasText ? (
        <div className="link-field">
          <LinkIcon name="text" />
          <input
            aria-label="Text"
            placeholder="Text"
            spellCheck={false}
            value={text}
            onFocus={() => setSuggesting(false)}
            onChange={(e) => setText(e.currentTarget.value)}
          />
        </div>
      ) : null}
      <div className="link-row">
        <div className="link-field">
          <SheetIcon name="link" />
          {place === undefined ? (
            <input
              aria-label="Link"
              autoFocus
              placeholder="Search or paste a link"
              spellCheck={false}
              role="combobox"
              aria-expanded={listShown}
              aria-controls="link-suggestions"
              aria-autocomplete="list"
              value={typed}
              onFocus={() => setSuggesting(true)}
              onChange={(e) => {
                setTyped(e.currentTarget.value);
                setSuggesting(true);
                setHighlight(-1);
              }}
              onKeyDown={onLinkKey}
            />
          ) : (
            <span className="link-place">
              <LinkIcon name={placeOfRange(place) ? 'range' : 'sheet'} size={16} />
              <span className="link-place-name">{placeLabel}</span>
              <button
                type="button"
                className="sheet-tool"
                aria-label={`Remove ${placeLabel}`}
                onClick={() => setPlace(undefined)}
              >
                <LinkIcon name="close" size={16} />
              </button>
            </span>
          )}
        </div>
        <button
          ref={applyButton}
          type="button"
          className="link-apply"
          autoFocus={place !== undefined}
          disabled={url === ''}
          onPointerDown={keepFocus}
          onClick={apply}
        >
          Apply
        </button>
      </div>
      {listShown ? (
        <div id="link-suggestions" className="link-suggestions" role="listbox" aria-label="Links">
          {suggestions.some((s) => s.kind === 'sheet') ? (
            <div className="link-suggestions-head" role="presentation">
              Sheets in this spreadsheet
            </div>
          ) : null}
          {suggestions.map((s, i) => (
            <div
              key={s.kind === 'sheet' ? s.id : 'range'}
              role="option"
              aria-selected={i === highlight}
              className="link-suggestion"
              onPointerDown={keepFocus}
              onPointerEnter={() => setHighlight(i)}
              onClick={() => choose(s)}
            >
              <LinkIcon name={s.kind === 'sheet' ? 'sheet' : 'range'} size={16} />
              <span>{s.kind === 'sheet' ? s.name : 'Select a range of cells to link'}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function placeOfRange(url: string) {
  return new URLSearchParams(url.slice(1)).has('range');
}
