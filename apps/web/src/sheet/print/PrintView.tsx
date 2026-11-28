// The print settings view (Ctrl+P), as Sheets has it: a preview of the pages beside the
// settings, and Next, which hands the pages to the browser's print (and so to a PDF).

import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { useEditor } from '../editor.tsx';
import { closePanel } from '../panels.ts';
import {
  contentSize,
  DEFAULT_SETTINGS,
  MARGINS,
  type Page,
  paginate,
  PAPERS,
  type PrintSettings,
  readSheet,
  usedRange,
} from './pages.ts';
import { PrintPage } from './PrintPage.tsx';

/** The preview's room for a page, in pixels: a page is shrunk to it, never enlarged. */
const PREVIEW_WIDTH = 620;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="print-field">
      <div className="print-field-label" aria-hidden="true">
        {label}
      </div>
      {children}
    </div>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <Field label={label}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value as T)}
      >
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function PrintView() {
  const editor = useEditor();
  const { workbook, sheets, sheet, selection } = editor;
  const dialog = useRef<HTMLDialogElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const set = <K extends keyof PrintSettings>(key: K, value: PrintSettings[K]) =>
    setSettings((old) => ({ ...old, [key]: value }));

  useLayoutEffect(() => {
    const el = dialog.current;
    if (el !== null && !el.open) el.showModal();
    next.current?.focus();
  }, []);

  // The view is modal: the workbook does not change while it is open.
  const pages: Page[] = useMemo(() => {
    const named = (id: string) =>
      readSheet(workbook, id, sheets.find((s) => s.id === id)?.name ?? '');
    if (settings.what === 'selection') {
      return paginate(named(sheet), selection.last, settings);
    }
    const ids =
      settings.what === 'workbook' ? sheets.filter((s) => !s.hidden).map((s) => s.id) : [sheet];
    return ids.flatMap((id) => {
      const data = named(id);
      const area = usedRange(data);
      return area === undefined ? [] : paginate(data, area, settings);
    });
  }, [workbook, sheets, sheet, selection.last, settings]);

  const { paperWidth, paperHeight } = contentSize(settings);
  const zoom = Math.min(1, PREVIEW_WIDTH / paperWidth);

  /** Closed at once, so that the keys pressed next go to the cells. */
  function close() {
    dialog.current?.close();
    closePanel();
    editor.focusGrid();
  }

  function print() {
    if (pages.length > 0) window.print();
  }

  return (
    <dialog
      ref={dialog}
      className="print-view"
      aria-label="Print settings"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="print-preview">
        {pages.length === 0 ? (
          <p className="print-empty">Nothing to print</p>
        ) : (
          pages.map((page, i) => (
            <div
              key={i}
              className="print-sheet"
              style={{ width: paperWidth * zoom, height: paperHeight * zoom }}
            >
              <div style={{ zoom }}>
                <PrintPage
                  page={page}
                  settings={settings}
                  label={`Page ${i + 1} of ${pages.length}`}
                />
              </div>
            </div>
          ))
        )}
      </div>
      <aside className="print-settings">
        <div className="print-head">
          <h2>Print settings</h2>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button
            ref={next}
            type="button"
            className="primary"
            disabled={pages.length === 0}
            onClick={print}
          >
            Next
          </button>
        </div>
        <div className="print-fields">
          <Choice
            label="Print"
            value={settings.what}
            options={[
              ['sheet', 'Current sheet'],
              ['workbook', 'Workbook'],
              ['selection', 'Selected cells'],
            ]}
            onChange={(v) => set('what', v)}
          />
          <Choice
            label="Paper size"
            value={settings.paper}
            options={Object.entries(PAPERS).map(([k, p]) => [k as PrintSettings['paper'], p.label])}
            onChange={(v) => set('paper', v)}
          />
          <Field label="Page orientation">
            <div className="print-radios" role="radiogroup" aria-label="Page orientation">
              {(['landscape', 'portrait'] as const).map((o) => (
                <label key={o}>
                  <input
                    type="radio"
                    name="print-orientation"
                    checked={settings.orientation === o}
                    onChange={() => set('orientation', o)}
                  />
                  {o === 'landscape' ? 'Landscape' : 'Portrait'}
                </label>
              ))}
            </div>
          </Field>
          <Choice
            label="Scale"
            value={settings.scale}
            options={[
              ['normal', 'Normal (100%)'],
              ['width', 'Fit to width'],
              ['page', 'Fit to page'],
            ]}
            onChange={(v) => set('scale', v)}
          />
          <Choice
            label="Margins"
            value={settings.margins}
            options={Object.entries(MARGINS).map(([k, m]) => [
              k as PrintSettings['margins'],
              m.label,
            ])}
            onChange={(v) => set('margins', v)}
          />
          <Field label="Formatting">
            <label className="print-check">
              <input
                type="checkbox"
                checked={settings.gridlines}
                onChange={(e) => set('gridlines', e.currentTarget.checked)}
              />
              Show gridlines
            </label>
          </Field>
          <Field label="Headers & footers">
            <label className="print-check">
              <input
                type="checkbox"
                checked={settings.repeatFrozenRows}
                onChange={(e) => set('repeatFrozenRows', e.currentTarget.checked)}
              />
              Repeat frozen rows
            </label>
          </Field>
        </div>
      </aside>
      <style>{`@page { size: ${paperWidth / 96}in ${paperHeight / 96}in; margin: 0; }`}</style>
      {createPortal(
        <div className="print-root" role="document" aria-label="Printed pages">
          {pages.map((page, i) => (
            <PrintPage key={i} page={page} settings={settings} />
          ))}
        </div>,
        document.body,
      )}
    </dialog>
  );
}
