// The print settings view (Ctrl+P), as Sheets has it: a preview of the pages beside the
// settings, and Next, which hands the pages to the browser's print (and so to a PDF).

import type { PageSetup, PageScale, PaperSize, PrintScope } from '@usual-office/core';
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { useEditor } from '../editor.tsx';
import { closePanel } from '../panels.ts';
import { paperNames } from '../ribbon/LayoutRibbon.tsx';
import { type Page, PAPERS, readSheet } from './pages.ts';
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

const scaleOptions: [Exclude<PageScale['type'], 'fitTo'>, string][] = [
  ['actual', 'Normal (100%)'],
  ['fitColumns', 'Fit to width'],
  ['fitPage', 'Fit to page'],
  ['fitRows', 'Fit all rows'],
  ['custom', 'Custom'],
];
const marginOptions: [Extract<PageSetup['margins'], string>, string][] = [
  ['normal', 'Normal'],
  ['wide', 'Wide'],
  ['narrow', 'Narrow'],
];
const sizes: [PaperSize, string][] = paperNames.map(([key, name]) => [
  key,
  key in PAPERS ? PAPERS[key as keyof typeof PAPERS].label : name,
]);

export function PrintView() {
  const editor = useEditor();
  const { workbook, sheets, sheet, selection } = editor;
  const dialog = useRef<HTMLDialogElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [scope, setScope] = useState<PrintScope>('sheet');
  const [ignore, setIgnore] = useState(false);
  const [override, setOverride] = useState<PageSetup>();
  const setup = override ?? workbook.pageLayout(sheet).setup;
  const update = (patch: Partial<PageSetup>) => setOverride({ ...setup, ...patch });

  useLayoutEffect(() => {
    const el = dialog.current;
    if (el !== null && !el.open) el.showModal();
    next.current?.focus();
  }, []);

  const result = useMemo(() => {
    try {
      const planned = workbook.printPlan({
        sheet,
        scope,
        ignorePrintArea: ignore,
        ...(scope === 'selection' ? { selection: selection.last } : {}),
        ...(override ? { setup: override } : {}),
      });
      const bySheet = new Map<string, Page['sheet']>();
      const pages = planned.map((plan) => {
        let data = bySheet.get(plan.sheet);
        if (!data) {
          data = readSheet(
            workbook,
            plan.sheet,
            sheets.find((entry) => entry.id === plan.sheet)?.name ?? '',
          );
          bySheet.set(plan.sheet, data);
        }
        const page: Page = { sheet: data, rows: plan.rows, cols: plan.columns, scale: plan.scale };
        return {
          plan,
          page,
          pageName: `paper${Math.round(plan.paperWidth)}x${Math.round(plan.paperHeight)}`,
        };
      });
      return { pages };
    } catch (error) {
      return { pages: [], error: error instanceof Error ? error.message : String(error) };
    }
  }, [workbook, sheets, sheet, selection.last, scope, ignore, override]);
  const { pages } = result;

  function close() {
    dialog.current?.close();
    closePanel();
    editor.focusGrid();
  }

  const namedPaper = new Map(
    pages.map(({ pageName, plan }) => [
      pageName,
      `@page ${pageName} { size: ${plan.paperWidth / 96}in ${plan.paperHeight / 96}in; margin: 0; }`,
    ]),
  );
  return (
    <dialog
      ref={dialog}
      className="print-view"
      aria-label="Print settings"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="print-preview">
        {pages.length === 0 ? (
          <p className="print-empty">{result.error ?? 'Nothing to print'}</p>
        ) : (
          pages.map(({ plan, page }, i) => {
            const zoom = Math.min(1, PREVIEW_WIDTH / plan.paperWidth);
            return (
              <div
                key={i}
                className="print-sheet"
                style={{ width: plan.paperWidth * zoom, height: plan.paperHeight * zoom }}
              >
                <div style={{ zoom }}>
                  <PrintPage page={page} plan={plan} label={`Page ${i + 1} of ${pages.length}`} />
                </div>
              </div>
            );
          })
        )}
      </div>
      <aside className="print-settings">
        <div className="print-head">
          <h2>Print settings</h2>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            ref={next}
            className="primary"
            disabled={pages.length === 0}
            onClick={() => window.print()}
          >
            Next
          </button>
        </div>
        <div className="print-fields">
          <Choice
            label="Print"
            value={scope}
            options={[
              ['sheet', 'Current sheet'],
              ['workbook', 'Workbook'],
              ['selection', 'Selected cells'],
            ]}
            onChange={setScope}
          />
          <Choice
            label="Paper size"
            value={setup.paper}
            options={sizes}
            onChange={(paper) => update({ paper })}
          />
          <Field label="Page orientation">
            <div className="print-radios" role="radiogroup" aria-label="Page orientation">
              {(['landscape', 'portrait'] as const).map((orientation) => (
                <label key={orientation}>
                  <input
                    type="radio"
                    name="print-orientation"
                    checked={setup.orientation === orientation}
                    onChange={() => update({ orientation })}
                  />
                  {orientation === 'landscape' ? 'Landscape' : 'Portrait'}
                </label>
              ))}
            </div>
          </Field>
          <Choice
            label="Scale"
            value={setup.scale.type === 'fitTo' ? 'fitPage' : setup.scale.type}
            options={scaleOptions}
            onChange={(type) =>
              update({ scale: type === 'custom' ? { type, percent: 100 } : { type } })
            }
          />
          {setup.scale.type === 'custom' ? (
            <Field label="Scale percentage">
              <input
                type="number"
                aria-label="Scale percentage"
                min={10}
                max={400}
                value={setup.scale.percent}
                onChange={(e) =>
                  update({ scale: { type: 'custom', percent: Number(e.target.value) } })
                }
              />
            </Field>
          ) : null}
          <Choice
            label="Margins"
            value={typeof setup.margins === 'string' ? setup.margins : 'normal'}
            options={marginOptions}
            onChange={(margins) => update({ margins })}
          />
          <Field label="Formatting">
            <label className="print-check">
              <input
                type="checkbox"
                checked={setup.gridlines}
                onChange={(e) => update({ gridlines: e.currentTarget.checked })}
              />{' '}
              Show gridlines
            </label>
            <label className="print-check">
              <input
                type="checkbox"
                checked={setup.headings}
                onChange={(e) => update({ headings: e.currentTarget.checked })}
              />{' '}
              Row and column headings
            </label>
            <label className="print-check">
              <input
                type="checkbox"
                checked={setup.color === 'blackAndWhite'}
                onChange={(e) =>
                  update({ color: e.currentTarget.checked ? 'blackAndWhite' : 'color' })
                }
              />{' '}
              Black and white
            </label>
          </Field>
          <Field label="Layout">
            <label className="print-check">
              <input
                type="checkbox"
                checked={ignore}
                onChange={(e) => setIgnore(e.currentTarget.checked)}
              />{' '}
              Ignore print area
            </label>
            <label className="print-check">
              <input
                type="checkbox"
                checked={setup.repeatFrozenRows}
                onChange={(e) => update({ repeatFrozenRows: e.currentTarget.checked })}
              />{' '}
              Repeat frozen rows
            </label>
            <label className="print-check">
              <input
                type="checkbox"
                checked={setup.centering.horizontal}
                onChange={(e) =>
                  update({ centering: { ...setup.centering, horizontal: e.currentTarget.checked } })
                }
              />{' '}
              Center horizontally
            </label>
            <label className="print-check">
              <input
                type="checkbox"
                checked={setup.centering.vertical}
                onChange={(e) =>
                  update({ centering: { ...setup.centering, vertical: e.currentTarget.checked } })
                }
              />{' '}
              Center vertically
            </label>
          </Field>
        </div>
      </aside>
      <style>{[...namedPaper.values()].join('\n')}</style>
      {createPortal(
        <div className="print-root" role="document" aria-label="Printed pages">
          {pages.map(({ plan, page, pageName }, i) => (
            <PrintPage key={i} page={page} plan={plan} pageName={pageName} />
          ))}
        </div>,
        document.body,
      )}
    </dialog>
  );
}
