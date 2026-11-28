import {
  fromA1,
  toA1,
  type DataAxis,
  type DataSortOrder,
  type DataValidation,
  type IconSet,
  type Range,
  type SplitDelimiter,
  type ValidationAlertStyle,
  type ValidationBound,
  type ValidationCriteria,
  type ValidationOperator,
} from '@usual-office/core';
import { useState } from 'react';

import { useEditor } from '../editor.tsx';
import { columnName } from '../filter/sheetFilter.ts';
import { RibbonDialog, RibbonField } from './controls.tsx';

function preview<T>(read: () => T): { value: T; error?: never } | { error: string; value?: never } {
  try {
    return { value: read() };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function rangeText(range: Range) {
  return `${toA1(range.startRow, range.startCol)}:${toA1(range.endRow, range.endCol)}`;
}

export function SplitText({ range, close }: { range: Range; close: () => void }) {
  const editor = useEditor();
  const [choices, setChoices] = useState<SplitDelimiter['type'][]>(['tab']);
  const [custom, setCustom] = useState('');
  const [overwrite, setOverwrite] = useState(false);
  const options: [SplitDelimiter['type'], string][] = [
    ['tab', 'Tab'],
    ['semicolon', 'Semicolon'],
    ['comma', 'Comma'],
    ['space', 'Space'],
    ['custom', 'Custom'],
  ];
  const delimiters: SplitDelimiter[] = choices.map((type) =>
    type === 'custom' ? { type, text: custom } : { type },
  );
  const result = preview(() => editor.workbook.splitTextPreview(editor.sheet, range, delimiters));
  const conflict = result.value?.conflict;
  const rows = new Map<number, string[]>();
  for (const { at, text } of result.value?.writes.slice(0, 120) ?? []) {
    const row = rows.get(at.row) ?? [];
    row.push(text);
    rows.set(at.row, row);
  }
  return (
    <RibbonDialog
      title="Split Text to Columns"
      close={close}
      disabled={!result.value?.writes.length || (conflict != null && !overwrite)}
      submit={() => {
        if (
          editor.apply({
            type: 'splitTextToColumns',
            sheet: editor.sheet,
            range,
            delimiters,
            overwrite,
          })
        )
          close();
      }}
    >
      <div className="ribbon-checks">
        {options.map(([type, label]) => (
          <label key={type}>
            <input
              type="checkbox"
              checked={choices.includes(type)}
              onChange={(event) =>
                setChoices(
                  event.target.checked
                    ? [...choices, type]
                    : choices.filter((item) => item !== type),
                )
              }
            />
            {label}
          </label>
        ))}
      </div>
      {choices.includes('custom') ? (
        <RibbonField label="Custom separator">
          <input value={custom} onChange={(e) => setCustom(e.target.value)} />
        </RibbonField>
      ) : null}
      <section className="ribbon-preview" aria-label="Preview">
        {rows.size === 0 ? (
          <p className="ribbon-info">No fields to split.</p>
        ) : (
          <table>
            <tbody>
              {[...rows].map(([row, cells]) => (
                <tr key={row}>
                  {cells.map((text, index) => (
                    <td key={index}>{text}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {result.error ? <p className="ribbon-error">{result.error}</p> : null}
      {conflict != null ? (
        <label>
          <input
            type="checkbox"
            checked={overwrite}
            onChange={(e) => setOverwrite(e.target.checked)}
          />{' '}
          Replace existing values starting at {toA1(conflict.row, conflict.col)}
        </label>
      ) : null}
    </RibbonDialog>
  );
}

export function FillPreview({ range, close }: { range: Range; close: () => void }) {
  const editor = useEditor();
  const outputColumn =
    editor.selection.active.col > range.startCol ? editor.selection.active.col : range.endCol + 1;
  const from = Math.min(range.startCol, Math.max(0, outputColumn - 1));
  const source = {
    ...range,
    startCol: from,
    endCol: Math.min(range.endCol, outputColumn - 1, from + 5),
  };
  const result = preview(() =>
    editor.workbook.flashFillPreview(editor.sheet, source, outputColumn),
  );
  return (
    <RibbonDialog
      title="Flash Fill"
      close={close}
      disabled={!result.value?.length}
      submit={() => {
        if (editor.apply({ type: 'flashFill', sheet: editor.sheet, source, outputColumn })) close();
      }}
    >
      <p className="ribbon-info">
        Source {rangeText(source)} · Output column {columnName(outputColumn)}
      </p>
      {result.error ? <p className="ribbon-error">{result.error}</p> : null}
      <section className="ribbon-preview" aria-label="Preview">
        <table>
          <tbody>
            {(result.value ?? []).slice(0, 30).map(({ at, text }) => (
              <tr key={toA1(at.row, at.col)}>
                <td>{toA1(at.row, at.col)}</td>
                <td>{text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </RibbonDialog>
  );
}

export function DuplicateCleanup({ range, close }: { range: Range; close: () => void }) {
  const editor = useEditor();
  const columns = Array.from(
    { length: range.endCol - range.startCol + 1 },
    (_, i) => i + range.startCol,
  );
  const table = editor.workbook
    .tables(editor.sheet)
    .find((entry) => rangeText(entry.range) === rangeText(range));
  const [selected, setSelected] = useState(columns);
  const [hasHeader, setHeader] = useState(table?.hasHeader ?? false);
  const result = selected.length
    ? preview(() => editor.workbook.duplicateRows(editor.sheet, range, selected, hasHeader))
    : undefined;
  return (
    <RibbonDialog
      title="Remove Duplicates"
      close={close}
      action="Remove duplicates"
      disabled={!result?.value?.length}
      submit={() => {
        if (
          editor.apply({
            type: 'removeDuplicates',
            sheet: editor.sheet,
            range,
            columns: selected,
            hasHeader,
          })
        )
          close();
      }}
    >
      <p className="ribbon-info">Range {rangeText(range)}</p>
      <label>
        <input
          type="checkbox"
          checked={hasHeader}
          disabled={table !== undefined}
          onChange={(e) => setHeader(e.target.checked)}
        />{' '}
        Data has header row
      </label>
      <div className="ribbon-checks" role="group" aria-label="Key columns">
        <button type="button" onClick={() => setSelected(columns)}>
          Select all
        </button>
        <button type="button" onClick={() => setSelected([])}>
          Clear selection
        </button>
        {columns.slice(0, 200).map((col) => (
          <label key={col}>
            <input
              type="checkbox"
              checked={selected.includes(col)}
              onChange={(e) =>
                setSelected(
                  e.target.checked ? [...selected, col] : selected.filter((value) => value !== col),
                )
              }
            />
            {hasHeader
              ? (editor.view.cells.find((cell) => cell.row === range.startRow && cell.col === col)
                  ?.display ?? columnName(col))
              : columnName(col)}
          </label>
        ))}
      </div>
      <section className="ribbon-preview" aria-label="Preview">
        {result?.error ? (
          <p className="ribbon-error">{result.error}</p>
        ) : (
          <p className="ribbon-info">{result?.value?.length ?? 0} duplicate rows</p>
        )}
      </section>
    </RibbonDialog>
  );
}

type SortDraft = {
  key: number;
  type: DataSortOrder['type'];
  descending: boolean;
  color: string;
  icon: number;
  set: IconSet;
};
const defaultSort = (key: number): SortDraft => ({
  key,
  type: 'values',
  descending: false,
  color: '#f5ca63',
  icon: 0,
  set: 'threeFlags',
});
const iconSets: IconSet[] = [
  'threeFlags',
  'threeArrows',
  'threeTrafficLights',
  'threeSymbols',
  'fourArrows',
  'fiveArrows',
];

function sortOrder(key: SortDraft): DataSortOrder {
  if (key.type === 'values') return { type: 'values', ascending: !key.descending };
  if (key.type === 'icon')
    return { type: 'icon', icon: { set: key.set, index: key.icon }, first: !key.descending };
  return { type: key.type, color: key.color, first: !key.descending };
}

export function CustomSort({ range, close }: { range: Range; close: () => void }) {
  const editor = useEditor();
  const [axis, setAxis] = useState<DataAxis>('rows');
  const [header, setHeader] = useState(false);
  const [caseSensitive, setCase] = useState(false);
  const [keys, setKeys] = useState([defaultSort(range.startCol)]);
  const first = axis === 'rows' ? range.startCol : range.startRow;
  const last = axis === 'rows' ? range.endCol : range.endRow;
  const update = (index: number, change: Partial<SortDraft>) =>
    setKeys(keys.map((key, at) => (at === index ? { ...key, ...change } : key)));
  function save() {
    if (
      editor.apply({
        type: 'sortData',
        sheet: editor.sheet,
        range,
        options: {
          axis,
          hasHeader: axis === 'rows' && header,
          caseSensitive,
          keys: keys.map((key) => ({ index: key.key, order: sortOrder(key) })),
        },
      })
    )
      close();
  }
  return (
    <RibbonDialog
      title="Custom Sort"
      close={close}
      action="Sort"
      submit={save}
      disabled={keys.some((key) => key.key < first || key.key > last)}
    >
      <p className="ribbon-info">Range {rangeText(range)}</p>
      <RibbonField label="Orientation">
        <select
          value={axis}
          onChange={(e) => {
            const next = e.target.value === 'rows' ? 'rows' : 'columns';
            setAxis(next);
            setKeys([defaultSort(next === 'rows' ? range.startCol : range.startRow)]);
          }}
        >
          <option value="rows">Top to bottom</option>
          <option value="columns">Left to right</option>
        </select>
      </RibbonField>
      <div className="ribbon-checks">
        <label>
          <input
            type="checkbox"
            checked={axis === 'rows' && header}
            disabled={axis !== 'rows'}
            onChange={(e) => setHeader(e.target.checked)}
          />{' '}
          Data has header row
        </label>
        <label>
          <input
            type="checkbox"
            checked={caseSensitive}
            onChange={(e) => setCase(e.target.checked)}
          />{' '}
          Case sensitive
        </label>
      </div>
      {keys.map((key, index) => (
        <fieldset key={index}>
          <legend>{index === 0 ? 'Sort by' : `Then by ${index}`}</legend>
          <div className="ribbon-grid-two">
            <RibbonField label={axis === 'rows' ? 'Column' : 'Row'}>
              <input
                value={key.key + 1}
                type="number"
                min={first + 1}
                max={last + 1}
                onChange={(e) => update(index, { key: Number(e.target.value) - 1 })}
              />
            </RibbonField>
            <RibbonField label="Sort on">
              <select
                value={key.type}
                onChange={(e) => update(index, { type: e.target.value as DataSortOrder['type'] })}
              >
                <option value="values">Cell values</option>
                <option value="cellColor">Cell color</option>
                <option value="fontColor">Font color</option>
                <option value="icon">Conditional formatting icon</option>
              </select>
            </RibbonField>
            <RibbonField label="Order">
              <select
                value={key.descending ? 'last' : 'first'}
                onChange={(e) => update(index, { descending: e.target.value === 'last' })}
              >
                <option value="first">{key.type === 'values' ? 'Ascending' : 'First'}</option>
                <option value="last">{key.type === 'values' ? 'Descending' : 'Last'}</option>
              </select>
            </RibbonField>
            {key.type === 'cellColor' || key.type === 'fontColor' ? (
              <RibbonField label="Color">
                <input
                  type="color"
                  value={key.color}
                  onChange={(e) => update(index, { color: e.target.value })}
                />
              </RibbonField>
            ) : null}
            {key.type === 'icon' ? (
              <>
                <RibbonField label="Icon set">
                  <select
                    value={key.set}
                    onChange={(e) => update(index, { set: e.target.value as IconSet })}
                  >
                    {iconSets.map((set) => (
                      <option value={set} key={set}>
                        {set}
                      </option>
                    ))}
                  </select>
                </RibbonField>
                <RibbonField label="Icon position">
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={key.icon + 1}
                    onChange={(e) => update(index, { icon: Number(e.target.value) - 1 })}
                  />
                </RibbonField>
              </>
            ) : null}
          </div>
          {index > 0 ? (
            <button type="button" onClick={() => setKeys(keys.filter((_, at) => index !== at))}>
              Remove level
            </button>
          ) : null}
        </fieldset>
      ))}
      <button
        type="button"
        disabled={keys.length >= 64}
        onClick={() => setKeys([...keys, defaultSort(first)])}
      >
        Add level
      </button>
    </RibbonDialog>
  );
}

const validationKinds: [ValidationCriteria['type'] | 'any', string][] = [
  ['any', 'Any value'],
  ['wholeNumber', 'Whole number'],
  ['decimal', 'Decimal'],
  ['list', 'List'],
  ['date', 'Date'],
  ['time', 'Time'],
  ['textLength', 'Text length'],
  ['custom', 'Custom formula'],
];
const operators: [ValidationOperator, string][] = [
  ['between', 'Between'],
  ['outside', 'Not between'],
  ['equal', 'Equal to'],
  ['notEqual', 'Not equal to'],
  ['less', 'Less than'],
  ['lessOrEqual', 'Less than or equal to'],
  ['greater', 'Greater than'],
  ['greaterOrEqual', 'Greater than or equal to'],
];
const parseBound = (text: string): ValidationBound | undefined =>
  text.startsWith('=')
    ? { type: 'formula', formula: text }
    : text.trim() !== '' && Number.isFinite(Number(text))
      ? { type: 'value', value: Number(text) }
      : undefined;
const boundText = (bound: ValidationBound | undefined) =>
  bound?.type === 'formula' ? bound.formula : (bound?.value.toString() ?? '');

export function ValidationSetup({ range, close }: { range: Range; close: () => void }) {
  const editor = useEditor();
  const { sheet, workbook } = editor;
  const existing = workbook.dataValidation(sheet, { row: range.startRow, col: range.startCol });
  const original = existing?.criteria;
  const comparison = original && 'comparison' in original ? original.comparison : undefined;
  const originalList = original?.type === 'list' ? original.source : undefined;
  const [kind, setKind] = useState<ValidationCriteria['type'] | 'any'>(original?.type ?? 'any');
  const [operator, setOperator] = useState(comparison?.operator ?? 'between');
  const [lo, setLo] = useState(boundText(comparison?.first));
  const [hi, setHi] = useState(boundText(comparison?.second));
  const [formula, setFormula] = useState(original?.type === 'custom' ? original.formula : '');
  const [values, setValues] = useState(
    originalList?.type === 'values' ? originalList.values.join(', ') : '',
  );
  const [listRef, setListRef] = useState(
    originalList?.type === 'range' ? rangeText(originalList.source.range) : '',
  );
  const [listSheet, setListSheet] = useState(
    originalList?.type === 'range' ? originalList.source.sheet : sheet,
  );
  const [ignoreBlank, setIgnoreBlank] = useState(existing?.ignoreBlank ?? true);
  const [message, setMessage] = useState(existing?.inputMessage?.text ?? '');
  const [alertText, setAlertText] = useState(existing?.errorAlert?.message?.text ?? '');
  const [style, setStyle] = useState<ValidationAlertStyle | 'off'>(
    existing?.errorAlert?.style ?? (existing ? 'off' : 'blocking'),
  );
  const numeric = kind !== 'any' && kind !== 'list' && kind !== 'custom';
  const secondNeeded = operator === 'between' || operator === 'outside';
  const makeRule = (): DataValidation | undefined => {
    let criteria: ValidationCriteria;
    if (kind === 'any') return undefined;
    if (kind === 'custom') {
      if (!formula.startsWith('=') || formula.length < 2) return undefined;
      criteria = { type: 'custom', formula };
    } else if (kind === 'list') {
      if (listRef.trim() !== '') {
        const parsed = preview(() => {
          const [from = '', to = from] = listRef.split(':');
          const a = fromA1(from.trim()),
            b = fromA1(to.trim());
          return {
            startRow: Math.min(a.row, b.row),
            startCol: Math.min(a.col, b.col),
            endRow: Math.max(a.row, b.row),
            endCol: Math.max(a.col, b.col),
          };
        });
        if (!parsed.value) return undefined;
        criteria = {
          type: 'list',
          source: { type: 'range', source: { sheet: listSheet, range: parsed.value } },
        };
      } else {
        const options = values
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean);
        if (!options.length) return undefined;
        criteria = { type: 'list', source: { type: 'values', values: options } };
      }
    } else {
      const first = parseBound(lo),
        second = secondNeeded ? parseBound(hi) : undefined;
      if (!first || (secondNeeded && !second)) return undefined;
      criteria = { type: kind, comparison: { operator, first, ...(second ? { second } : {}) } };
    }
    return {
      criteria,
      ignoreBlank,
      ...(message ? { inputMessage: { text: message } } : {}),
      ...(style !== 'off'
        ? { errorAlert: { style, ...(alertText ? { message: { text: alertText } } : {}) } }
        : {}),
    };
  };
  const rule = makeRule();
  return (
    <RibbonDialog
      title="Data Validation"
      close={close}
      disabled={kind !== 'any' && !rule}
      submit={() => {
        if (editor.apply({ type: 'setDataValidation', sheet, range, ...(rule ? { rule } : {}) }))
          close();
      }}
    >
      <p className="ribbon-info">Range {rangeText(range)}</p>
      <RibbonField label="Allow">
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          {validationKinds.map(([value, label]) => (
            <option value={value} key={value}>
              {label}
            </option>
          ))}
        </select>
      </RibbonField>
      {numeric ? (
        <>
          <RibbonField label="Comparison">
            <select
              value={operator}
              onChange={(e) => setOperator(e.target.value as ValidationOperator)}
            >
              {operators.map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </RibbonField>
          <RibbonField label={secondNeeded ? 'Minimum' : 'Value'}>
            <input value={lo} onChange={(e) => setLo(e.target.value)} />
          </RibbonField>
          {secondNeeded ? (
            <RibbonField label="Maximum">
              <input value={hi} onChange={(e) => setHi(e.target.value)} />
            </RibbonField>
          ) : null}
        </>
      ) : null}
      {kind === 'custom' ? (
        <RibbonField label="Formula">
          <input value={formula} onChange={(e) => setFormula(e.target.value)} />
        </RibbonField>
      ) : null}
      {kind === 'list' ? (
        <>
          <RibbonField label="List values">
            <input
              placeholder="North, South, West"
              value={values}
              onChange={(e) => setValues(e.target.value)}
            />
          </RibbonField>
          <RibbonField label="Source range">
            <input
              placeholder="A1:A5"
              value={listRef}
              onChange={(e) => setListRef(e.target.value)}
            />
          </RibbonField>
          {listRef ? (
            <RibbonField label="Source sheet">
              <select value={listSheet} onChange={(e) => setListSheet(e.target.value)}>
                {editor.sheets.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </RibbonField>
          ) : null}
        </>
      ) : null}
      {kind === 'any' ? null : (
        <>
          <label>
            <input
              type="checkbox"
              checked={ignoreBlank}
              onChange={(e) => setIgnoreBlank(e.target.checked)}
            />{' '}
            Ignore blank
          </label>
          <RibbonField label="Input message">
            <input maxLength={255} value={message} onChange={(e) => setMessage(e.target.value)} />
          </RibbonField>
          <RibbonField label="Error alert">
            <select value={style} onChange={(e) => setStyle(e.target.value as typeof style)}>
              <option value="blocking">Blocking</option>
              <option value="warning">Warning</option>
              <option value="off">Off</option>
            </select>
          </RibbonField>
          {style !== 'off' ? (
            <RibbonField label="Alert message">
              <input
                maxLength={255}
                value={alertText}
                onChange={(e) => setAlertText(e.target.value)}
              />
            </RibbonField>
          ) : null}
        </>
      )}
    </RibbonDialog>
  );
}
