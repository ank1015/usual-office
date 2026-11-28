import { type Op, type PageSetup, type PageScale, type PaperSize } from '@usual-office/core';
import { useState } from 'react';

import { useEditor } from '../editor.tsx';
import { openPanel } from '../panels.ts';
import { MenuItem, PopupTool, Tool } from '../toolbar/tools.tsx';
import { RibbonDialog, RibbonField, RibbonGroup, RibbonTab } from './controls.tsx';

export const paperNames: [PaperSize, string][] = [
  ['letter', 'Letter'],
  ['legal', 'Legal'],
  ['statement', 'Statement'],
  ['executive', 'Executive'],
  ['a3', 'A3'],
  ['a4', 'A4'],
  ['a5', 'A5'],
  ['b4', 'B4'],
  ['b5', 'B5'],
  ['tabloid', 'Tabloid'],
];
const scales: [Exclude<PageScale['type'], 'fitTo'>, string][] = [
  ['actual', 'No scaling'],
  ['fitPage', 'Fit sheet on one page'],
  ['fitColumns', 'Fit all columns'],
  ['fitRows', 'Fit all rows'],
  ['custom', 'Custom scaling'],
];

export function LayoutRibbon() {
  const editor = useEditor();
  const [settings, setSettings] = useState(false);
  const { sheet, ranges, selection, workbook } = editor;
  const layout = workbook.pageLayout(sheet);
  const { row, col } = selection.active;
  const atBreak = row > 0 || col > 0;
  const breakOp = (enabled: boolean): Op => ({
    type: 'setPageBreak',
    sheet,
    enabled,
    ...(row === 0 ? {} : { row }),
    ...(col === 0 ? {} : { column: col }),
  });
  return (
    <RibbonTab>
      <RibbonGroup label="Print setup">
        <Tool
          label="Page Setup"
          icon="print"
          className="ribbon-label"
          onClick={() => setSettings(true)}
        >
          Page Setup
        </Tool>
        <Tool label="Print Preview" className="ribbon-label" onClick={() => openPanel('print')}>
          Print Preview
        </Tool>
        <PopupTool label="Print Area" content="Print Area">
          {({ close }) => (
            <>
              <MenuItem
                onSelect={() => {
                  editor.apply({ type: 'setPrintAreas', sheet, areas: ranges });
                  close();
                }}
              >
                Set Print Area
              </MenuItem>
              <MenuItem
                onSelect={() => {
                  editor.apply(ranges.map((area) => ({ type: 'addPrintArea', sheet, area })));
                  close();
                }}
              >
                Add to Print Area
              </MenuItem>
              <MenuItem
                disabled={layout.printAreas.length === 0}
                onSelect={() => {
                  editor.apply({ type: 'setPrintAreas', sheet, areas: [] });
                  close();
                }}
              >
                Clear Print Area
              </MenuItem>
            </>
          )}
        </PopupTool>
        <PopupTool label="Breaks" content="Breaks">
          {({ close }) => (
            <>
              <MenuItem
                disabled={!atBreak}
                onSelect={() => {
                  editor.apply(breakOp(true));
                  close();
                }}
              >
                Insert Page Break
              </MenuItem>
              <MenuItem
                disabled={!layout.rowBreaks.includes(row) && !layout.columnBreaks.includes(col)}
                onSelect={() => {
                  editor.apply(breakOp(false));
                  close();
                }}
              >
                Remove Page Break
              </MenuItem>
              <MenuItem
                disabled={layout.rowBreaks.length + layout.columnBreaks.length === 0}
                onSelect={() => {
                  editor.apply({ type: 'resetPageBreaks', sheet });
                  close();
                }}
              >
                Reset All Page Breaks
              </MenuItem>
            </>
          )}
        </PopupTool>
      </RibbonGroup>
      <RibbonGroup label="Worksheet">
        <Tool
          label="Sheet Right-to-Left"
          className="ribbon-label"
          pressed={layout.rightToLeft}
          onClick={() =>
            editor.apply({ type: 'setSheetRightToLeft', sheet, enabled: !layout.rightToLeft })
          }
        >
          Sheet Right-to-Left
        </Tool>
      </RibbonGroup>
      {settings ? (
        <PageSetupDialog initial={layout.setup} close={() => setSettings(false)} />
      ) : null}
    </RibbonTab>
  );
}

function PageSetupDialog({ initial, close }: { initial: PageSetup; close: () => void }) {
  const editor = useEditor();
  const [setup, setSetup] = useState(initial);
  const change = (patch: Partial<PageSetup>) => setSetup((previous) => ({ ...previous, ...patch }));
  const percent = setup.scale.type === 'custom' ? setup.scale.percent : undefined;
  function submit() {
    if (editor.apply({ type: 'setPageSetup', sheet: editor.sheet, setup })) {
      close();
      editor.focusGrid();
    }
  }
  return (
    <RibbonDialog
      title="Page Setup"
      close={close}
      submit={submit}
      disabled={
        percent !== undefined && (!Number.isInteger(percent) || percent < 10 || percent > 400)
      }
    >
      <div className="ribbon-grid-two">
        <RibbonField label="Paper size">
          <select
            value={setup.paper}
            onChange={(e) => change({ paper: e.target.value as PaperSize })}
          >
            {paperNames.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </RibbonField>
        <RibbonField label="Orientation">
          <select
            value={setup.orientation}
            onChange={(e) =>
              change({ orientation: e.target.value === 'portrait' ? 'portrait' : 'landscape' })
            }
          >
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </RibbonField>
        <RibbonField label="Margins">
          <select
            value={typeof setup.margins === 'string' ? setup.margins : 'normal'}
            onChange={(e) =>
              change({ margins: e.target.value as Extract<PageSetup['margins'], string> })
            }
          >
            <option value="normal">Normal</option>
            <option value="wide">Wide</option>
            <option value="narrow">Narrow</option>
          </select>
        </RibbonField>
        <RibbonField label="Scaling">
          <select
            value={setup.scale.type}
            onChange={(e) => {
              const type = e.target.value as Exclude<PageScale['type'], 'fitTo'>;
              change({ scale: type === 'custom' ? { type, percent: 100 } : { type } });
            }}
          >
            {scales.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </RibbonField>
      </div>
      {percent === undefined ? null : (
        <RibbonField label="Scale percent">
          <input
            type="number"
            min={10}
            max={400}
            value={percent}
            onChange={(e) => change({ scale: { type: 'custom', percent: Number(e.target.value) } })}
          />
        </RibbonField>
      )}
      <div className="ribbon-checks">
        <label>
          <input
            type="checkbox"
            checked={setup.gridlines}
            onChange={(e) => change({ gridlines: e.target.checked })}
          />{' '}
          Gridlines
        </label>
        <label>
          <input
            type="checkbox"
            checked={setup.headings}
            onChange={(e) => change({ headings: e.target.checked })}
          />{' '}
          Row and column headings
        </label>
        <label>
          <input
            type="checkbox"
            checked={setup.color === 'blackAndWhite'}
            onChange={(e) => change({ color: e.target.checked ? 'blackAndWhite' : 'color' })}
          />{' '}
          Black and white
        </label>
        <label>
          <input
            type="checkbox"
            checked={setup.repeatFrozenRows}
            onChange={(e) => change({ repeatFrozenRows: e.target.checked })}
          />{' '}
          Repeat frozen rows
        </label>
        <label>
          <input
            type="checkbox"
            checked={setup.centering.horizontal}
            onChange={(e) =>
              change({ centering: { ...setup.centering, horizontal: e.target.checked } })
            }
          />{' '}
          Center horizontally
        </label>
        <label>
          <input
            type="checkbox"
            checked={setup.centering.vertical}
            onChange={(e) =>
              change({ centering: { ...setup.centering, vertical: e.target.checked } })
            }
          />{' '}
          Center vertically
        </label>
      </div>
    </RibbonDialog>
  );
}
