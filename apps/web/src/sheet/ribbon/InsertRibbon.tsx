import {
  type ChartPreset,
  type DrawingContent,
  type DrawingPlacement,
  type ImageFormat,
  insertChartCatalog,
  type Op,
  type PivotAggregate,
  shapeCatalog,
  tableStyleCatalog,
  type TableStylePreset,
  toA1,
} from '@usual-office/core';
import { useMemo, useState } from 'react';

import { insertChart } from '../chart/insertChart.ts';
import { CommentTool } from '../comments/CommentTool.tsx';
import { type Editor, useEditor } from '../editor.tsx';
import { dataRegion } from '../filter/sheetFilter.ts';
import { openLinkBox } from '../links/links.ts';
import { canConvertToTable, rangeToConvert } from '../table/tableActions.ts';
import { Tool } from '../toolbar/tools.tsx';
import { RibbonDialog, RibbonField, RibbonGroup, RibbonTab } from './controls.tsx';

type Dialog = 'table' | 'pivot' | 'picture' | 'shape' | 'text' | 'chart' | 'slicer';

export function InsertRibbon() {
  const editor = useEditor();
  const [dialog, setDialog] = useState<Dialog>();
  const close = () => setDialog(undefined);
  const { sheet, ranges, selection, workbook } = editor;
  const pivots = workbook.pivotTables(sheet);
  const table = canConvertToTable(editor);
  function show(next: Dialog) {
    return () => setDialog(next);
  }
  return (
    <RibbonTab>
      <RibbonGroup label="Tables">
        <Tool label="PivotTable" icon="table" className="ribbon-label" onClick={show('pivot')}>
          PivotTable
        </Tool>
        <Tool
          label="Table"
          icon="table"
          className="ribbon-label"
          disabled={!table}
          onClick={show('table')}
        >
          Table
        </Tool>
      </RibbonGroup>
      <RibbonGroup label="Illustrations">
        <Tool label="Pictures" className="ribbon-label" onClick={show('picture')}>
          Pictures
        </Tool>
        <Tool label="Shapes" className="ribbon-label" onClick={show('shape')}>
          Shapes
        </Tool>
        <Tool label="Text Box" className="ribbon-label" onClick={show('text')}>
          Text Box
        </Tool>
      </RibbonGroup>
      <RibbonGroup label="Analyze">
        <Tool label="Charts" icon="chart" className="ribbon-label" onClick={show('chart')}>
          Charts
        </Tool>
        <Tool
          label="Slicer"
          icon="filter"
          className="ribbon-label"
          disabled={pivots.length === 0}
          onClick={show('slicer')}
        >
          Slicer
        </Tool>
        <Tool
          label="Checkbox"
          icon="check"
          className="ribbon-label"
          pressed={
            workbook.format(sheet, selection.active.row, selection.active.col).checkbox === true
          }
          onClick={() =>
            editor.apply({
              type: 'setCheckboxes',
              sheet,
              ranges,
              enabled:
                workbook.format(sheet, selection.active.row, selection.active.col).checkbox !==
                true,
            })
          }
        >
          Checkbox
        </Tool>
      </RibbonGroup>
      <RibbonGroup label="Links and notes">
        <Tool
          label="Insert link"
          icon="link"
          className="ribbon-label"
          onClick={() => openLinkBox(editor)}
        >
          Link
        </Tool>
        <CommentTool />
      </RibbonGroup>
      {dialog === 'table' ? <TableInsert close={close} /> : null}
      {dialog === 'pivot' ? <PivotInsert close={close} /> : null}
      {dialog === 'picture' || dialog === 'shape' || dialog === 'text' ? (
        <DrawingInsert mode={dialog} close={close} />
      ) : null}
      {dialog === 'chart' ? <ChartGallery close={close} /> : null}
      {dialog === 'slicer' && pivots.length ? <SlicerInsert close={close} /> : null}
    </RibbonTab>
  );
}

function TableInsert({ close }: { close: () => void }) {
  const editor = useEditor();
  const range = rangeToConvert(editor);
  const styles = useMemo(() => tableStyleCatalog(), []);
  const names = new Set(
    editor.sheets.flatMap(({ id }) =>
      editor.workbook.tables(id).map(({ name }) => name.toLowerCase()),
    ),
  );
  let number = 1;
  while (names.has(`table${number}`)) number++;
  const [name, setName] = useState(`Table${number}`);
  const [hasHeader, setHeader] = useState(true);
  const [preset, setPreset] = useState('');
  const style = styles[Number(preset) - 1];
  return (
    <RibbonDialog
      title="Create Table"
      close={close}
      action="Insert"
      disabled={!name.trim()}
      submit={() => {
        if (
          editor.apply({
            type: 'addStyledTable',
            sheet: editor.sheet,
            id: crypto.randomUUID(),
            name,
            range,
            hasHeader,
            style: style ? { preset: style } : {},
          })
        )
          close();
      }}
    >
      <p className="ribbon-info">
        Range {toA1(range.startRow, range.startCol)}:{toA1(range.endRow, range.endCol)}
      </p>
      <RibbonField label="Table name">
        <input value={name} onChange={(event) => setName(event.target.value)} />
      </RibbonField>
      <label>
        <input
          type="checkbox"
          checked={hasHeader}
          onChange={(event) => setHeader(event.target.checked)}
        />{' '}
        My table has headers
      </label>
      <RibbonField label="Table style">
        <select value={preset} onChange={(event) => setPreset(event.target.value)}>
          <option value="">Default</option>
          {styles.map((entry: TableStylePreset, index) => (
            <option key={index} value={index + 1}>
              {entry.family} {entry.index}
            </option>
          ))}
        </select>
      </RibbonField>
    </RibbonDialog>
  );
}

function pivotRange(editor: Editor) {
  const active = editor.selection.active;
  const last = editor.selection.last;
  return last.startRow === last.endRow && last.startCol === last.endCol
    ? dataRegion(editor.view.cells, active)
    : last;
}

const aggregates: [PivotAggregate, string][] = [
  ['sum', 'Sum'],
  ['count', 'Count'],
  ['countNumbers', 'Count numbers'],
  ['average', 'Average'],
  ['min', 'Minimum'],
  ['max', 'Maximum'],
  ['product', 'Product'],
  ['standardDeviation', 'Standard deviation'],
  ['standardDeviationPopulation', 'Population standard deviation'],
  ['variance', 'Variance'],
  ['variancePopulation', 'Population variance'],
];

function PivotInsert({ close }: { close: () => void }) {
  const editor = useEditor();
  const range = pivotRange(editor);
  const last = editor.view.layout.columnCount - 1;
  const fields = Array.from(
    { length: Math.min(256, range.endCol - range.startCol + 1) },
    (_, index) =>
      editor.view.cells.find(
        (cell) => cell.row === range.startRow && cell.col === range.startCol + index,
      )?.display || `Field ${index + 1}`,
  );
  const [row, setRow] = useState('0');
  const [col, setCol] = useState('');
  const [value, setValue] = useState(String(Math.min(1, fields.length - 1)));
  const [aggregate, setAggregate] = useState<PivotAggregate>('sum');
  const [newSheet, setNewSheet] = useState(false);

  function apply() {
    const target = newSheet ? crypto.randomUUID() : editor.sheet;
    const occupied = new Set(editor.sheets.map((sheet) => sheet.name.toLowerCase()));
    let no = 1;
    while (occupied.has(`pivot ${no}`)) no++;
    const ops: Op[] = newSheet ? [{ type: 'addSheet', id: target, name: `Pivot ${no}` }] : [];
    const anchor = newSheet
      ? { row: 0, col: 0 }
      : {
          row:
            range.endCol + 2 <= last
              ? range.startRow
              : Math.min(range.endRow + 2, editor.view.layout.rowCount - 1),
          col: range.endCol + 2 <= last ? range.endCol + 2 : range.startCol,
        };
    ops.push({
      type: 'setPivotTable',
      sheet: target,
      pivot: {
        id: crypto.randomUUID(),
        anchor,
        source: { type: 'range', sheet: editor.sheet, range },
        rows: row === '' ? [] : [Number(row)],
        columns: col === '' ? [] : [Number(col)],
        measures: [{ field: Number(value), aggregate }],
        filters: [],
      },
    });
    if (editor.apply(ops)) close();
  }

  const labels = fields.map((name, index) => (
    <option key={index} value={index}>
      {name}
    </option>
  ));
  return (
    <RibbonDialog
      title="Insert PivotTable"
      close={close}
      action="Insert"
      submit={apply}
      disabled={range.startRow === range.endRow}
    >
      <p className="ribbon-info">
        Source {toA1(range.startRow, range.startCol)}:{toA1(range.endRow, range.endCol)}
      </p>
      <div className="ribbon-grid-two">
        <RibbonField label="Rows">
          <select value={row} onChange={(event) => setRow(event.target.value)}>
            <option value="">None</option>
            {labels}
          </select>
        </RibbonField>
        <RibbonField label="Columns">
          <select value={col} onChange={(event) => setCol(event.target.value)}>
            <option value="">None</option>
            {labels}
          </select>
        </RibbonField>
        <RibbonField label="Values">
          <select value={value} onChange={(event) => setValue(event.target.value)}>
            {labels}
          </select>
        </RibbonField>
        <RibbonField label="Summarize by">
          <select
            value={aggregate}
            onChange={(event) => setAggregate(event.target.value as PivotAggregate)}
          >
            {aggregates.map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
        </RibbonField>
      </div>
      <label>
        <input
          type="checkbox"
          checked={newSheet}
          onChange={(event) => setNewSheet(event.target.checked)}
        />{' '}
        Place on a new worksheet
      </label>
    </RibbonDialog>
  );
}

function SlicerInsert({ close }: { close: () => void }) {
  const editor = useEditor();
  const pivots = editor.workbook.pivotTables(editor.sheet);
  const [pivot, setPivot] = useState(pivots[0]?.id ?? '');
  const [field, setField] = useState(0);
  const names = pivot ? editor.workbook.pivotData(editor.sheet, pivot).fields : [];
  const at = editor.selection.active;
  return (
    <RibbonDialog
      title="Insert Slicer"
      close={close}
      action="Insert"
      disabled={names.length === 0}
      submit={() => {
        if (
          editor.apply({
            type: 'setSlicer',
            sheet: editor.sheet,
            slicer: {
              id: crypto.randomUUID(),
              pivots: [pivot],
              field,
              selected: [],
              anchor: { ...at, dx: 8, dy: 6 },
              width: 196,
              height: 180,
            },
          })
        )
          close();
      }}
    >
      <RibbonField label="PivotTable">
        <select
          value={pivot}
          onChange={(event) => {
            setPivot(event.target.value);
            setField(0);
          }}
        >
          {pivots.map((entry) => (
            <option key={entry.id} value={entry.id}>
              Pivot at {toA1(entry.anchor.row, entry.anchor.col)}
            </option>
          ))}
        </select>
      </RibbonField>
      <RibbonField label="Field">
        <select value={field} onChange={(event) => setField(Number(event.target.value))}>
          {names.map((name, index) => (
            <option key={index} value={index}>
              {name}
            </option>
          ))}
        </select>
      </RibbonField>
    </RibbonDialog>
  );
}

const formatOf = (file: File): ImageFormat | undefined => {
  const ext = file.name.split('.').at(-1)?.toLowerCase();
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'jpeg';
    case 'tif':
    case 'tiff':
      return 'tiff';
    case 'png':
    case 'gif':
    case 'webp':
    case 'bmp':
    case 'ico':
      return ext;
    default:
      return undefined;
  }
};

function DrawingInsert({ mode, close }: { mode: 'picture' | 'shape' | 'text'; close: () => void }) {
  const editor = useEditor();
  const shapes = useMemo(() => shapeCatalog(), []);
  const [name, setName] = useState(shapes[0]?.name ?? '');
  const [text, setText] = useState('');
  const [inCell, setInCell] = useState(false);
  const [file, setFile] = useState<File>();
  const [color, setColor] = useState('#dcd1ef');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const title =
    mode === 'picture' ? 'Insert Picture' : mode === 'shape' ? 'Insert Shape' : 'Insert Text Box';
  const at = editor.selection.active;
  const add = (content: DrawingContent) => {
    const placement: DrawingPlacement =
      mode === 'picture' && inCell
        ? { type: 'inCell', cell: at }
        : {
            type: 'overCells',
            anchor: { ...at, dx: 6, dy: 6 },
            width: mode === 'picture' ? 260 : 160,
            height: mode === 'picture' ? 180 : 88,
          };
    if (
      editor.apply({
        type: 'setDrawing',
        sheet: editor.sheet,
        drawing: { id: crypto.randomUUID(), placement, content },
      })
    )
      close();
  };

  async function submit() {
    if (mode === 'shape') {
      add({ type: 'shape', shape: name, text, style: { fill: color } });
      return;
    }
    if (mode === 'text') {
      add({ type: 'textBox', text, style: { fill: color } });
      return;
    }
    if (!file) return;
    const format = formatOf(file);
    if (!format || file.size > 4 * 1024 * 1024) {
      setMessage('Choose a supported image up to 4 MB.');
      return;
    }
    setBusy(true);
    try {
      add({
        type: 'picture',
        format,
        bytes: base64(new Uint8Array(await file.arrayBuffer())),
        altText: text,
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <RibbonDialog
      title={title}
      close={close}
      action="Insert"
      submit={() => void submit()}
      disabled={busy || (mode === 'picture' && !file) || (mode === 'text' && !text.trim())}
    >
      {mode === 'shape' ? (
        <RibbonField label="Shape">
          <select value={name} onChange={(event) => setName(event.target.value)}>
            {Object.entries(Object.groupBy(shapes, (item) => item.group)).map(([group, items]) => (
              <optgroup label={group} key={group}>
                {items?.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </RibbonField>
      ) : null}
      {mode === 'picture' ? (
        <>
          <RibbonField label="Picture from device">
            <input
              type="file"
              accept=".png,.jpg,.jpeg,.gif,.webp,.bmp,.tiff,.tif,.ico"
              onChange={(event) => {
                setFile(event.target.files?.[0]);
                setMessage('');
              }}
            />
          </RibbonField>
          <RibbonField label="Placement">
            <select
              value={inCell ? 'inCell' : 'over'}
              onChange={(event) => setInCell(event.target.value === 'inCell')}
            >
              <option value="over">Place over cells</option>
              <option value="inCell">Place in cell</option>
            </select>
          </RibbonField>
        </>
      ) : (
        <RibbonField label="Fill">
          <input type="color" value={color} onChange={(event) => setColor(event.target.value)} />
        </RibbonField>
      )}
      <RibbonField label={mode === 'picture' ? 'Alt text' : 'Text'}>
        <textarea
          rows={mode === 'picture' ? 2 : 3}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </RibbonField>
      {message ? <p className="ribbon-error">{message}</p> : null}
    </RibbonDialog>
  );
}

function ChartGallery({ close }: { close: () => void }) {
  const editor = useEditor();
  const presets = useMemo(() => insertChartCatalog(), []);
  const [index, setIndex] = useState(0);
  const picked = presets[index];
  function add(preset: ChartPreset) {
    close();
    insertChart(editor, preset);
  }
  return (
    <RibbonDialog
      title="Insert Chart"
      close={close}
      action="Insert"
      disabled={!picked}
      submit={() => {
        if (picked) add(picked);
      }}
    >
      <div className="ribbon-list chart-presets" role="group" aria-label="Chart types">
        {presets.map((preset, i) => (
          <button
            key={preset.label}
            type="button"
            aria-pressed={i === index}
            onClick={() => setIndex(i)}
          >
            {preset.label}
          </button>
        ))}
      </div>
    </RibbonDialog>
  );
}

/** A picture's bytes as the engine keeps them: base64. */
function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}
