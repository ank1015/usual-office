// The chart editor, a sidebar as in Sheets: Setup (the chart's type, its data range, its X-axis
// and series, how the data is cut) and Customize (style, titles, series, legend). It edits the
// selected chart; each change is one change of the chart's spec, undone as one.

import type {
  ChartKind,
  ChartSeries,
  ChartSpec,
  DataRange,
  LegendPosition,
  SeriesKind,
  Stacking,
} from '@usual-office/core';
import { toA1 } from '@usual-office/core';
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { useEditor } from '../editor.tsx';
import { closePanel } from '../panels.ts';
import { ColorPicker } from '../toolbar/ColorPicker.tsx';
import { CHART_UI, leaveChart, useSelectedChart } from './chartStore.ts';
import { seriesColor, seriesName } from './ChartSvg.tsx';
import { cutOf, parseRange, rangeText, recut, specRange } from './data.ts';
import { useCharts } from './useCharts.ts';
import './chart.css';

/** The chart type picker's choices: a type and how it stacks. */
const TYPES: { value: string; label: string; kind: ChartKind; stacking: Stacking }[] = [
  { value: 'line', label: 'Line chart', kind: 'line', stacking: 'none' },
  { value: 'column', label: 'Column chart', kind: 'column', stacking: 'none' },
  { value: 'column-stacked', label: 'Stacked column chart', kind: 'column', stacking: 'stacked' },
  {
    value: 'column-percent',
    label: '100% stacked column chart',
    kind: 'column',
    stacking: 'percent',
  },
  { value: 'bar', label: 'Bar chart', kind: 'bar', stacking: 'none' },
  { value: 'bar-stacked', label: 'Stacked bar chart', kind: 'bar', stacking: 'stacked' },
  { value: 'bar-percent', label: '100% stacked bar chart', kind: 'bar', stacking: 'percent' },
  { value: 'area', label: 'Area chart', kind: 'area', stacking: 'none' },
  { value: 'area-stacked', label: 'Stacked area chart', kind: 'area', stacking: 'stacked' },
  { value: 'area-percent', label: '100% stacked area chart', kind: 'area', stacking: 'percent' },
  { value: 'pie', label: 'Pie chart', kind: 'pie', stacking: 'none' },
  { value: 'doughnut', label: 'Doughnut chart', kind: 'doughnut', stacking: 'none' },
  { value: 'scatter', label: 'Scatter chart', kind: 'scatter', stacking: 'none' },
  { value: 'combo', label: 'Combo chart', kind: 'combo', stacking: 'none' },
];

const STACKABLE: ChartKind[] = ['column', 'bar', 'area', 'line'];

function typeOf(spec: ChartSpec) {
  const stacking = STACKABLE.includes(spec.kind) ? (spec.stacking ?? 'none') : 'none';
  return (
    TYPES.find((t) => t.kind === spec.kind && t.stacking === stacking)?.value ??
    TYPES.find((t) => t.kind === spec.kind)?.value ??
    'column'
  );
}

const LEGENDS: [LegendPosition, string][] = [
  ['auto', 'Auto'],
  ['top', 'Top'],
  ['bottom', 'Bottom'],
  ['left', 'Left'],
  ['right', 'Right'],
  ['inside', 'Inside'],
  ['none', 'None'],
];

type TitleKey = 'title' | 'subtitle' | 'xAxisTitle' | 'yAxisTitle';
const TITLES: [TitleKey, string][] = [
  ['title', 'Chart title'],
  ['subtitle', 'Chart subtitle'],
  ['xAxisTitle', 'Horizontal axis title'],
  ['yAxisTitle', 'Vertical axis title'],
];

type FieldProps = {
  label: string;
  value: string;
  onCommit: (text: string) => void;
  placeholder?: string;
};

/** A text box that changes the chart when it is left or Enter is pressed: one change per edit. */
function Field(props: FieldProps) {
  // A change from elsewhere (undo, another field) starts it afresh.
  return <FieldInput key={props.value} {...props} />;
}

function FieldInput({ label, value, onCommit, placeholder }: FieldProps) {
  const [draft, setDraft] = useState(value);
  return (
    <input
      className="chart-field"
      aria-label={label}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (draft !== value) onCommit(draft);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setDraft(value);
        }
      }}
    />
  );
}

function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <select
      className="chart-select"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.currentTarget.value as T)}
    >
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}

/** A colour swatch that opens the app's colour picker. */
function ColorButton({
  label,
  value,
  onPick,
}: {
  label: string;
  value: string | undefined;
  onPick: (color: string | null) => void;
}) {
  const id = useId();
  const popup = useRef<HTMLDivElement>(null);
  return (
    <>
      <button
        type="button"
        className="chart-color"
        aria-label={label}
        aria-haspopup="dialog"
        onClick={(e) => {
          const el = popup.current;
          if (el === null) return;
          if (el.matches(':popover-open')) el.hidePopover();
          else el.showPopover({ source: e.currentTarget });
        }}
      >
        <span className="chart-swatch" style={{ background: value ?? '#ffffff' }} />
        <span>{value ?? 'Default'}</span>
      </button>
      <div
        id={id}
        ref={popup}
        className="sheet-popup"
        role="dialog"
        aria-label={label}
        popover="auto"
      >
        <ColorPicker
          value={value}
          onPick={(color) => {
            popup.current?.hidePopover();
            onPick(color);
          }}
        />
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="chart-row">
      <span className="chart-label">{label}</span>
      {children}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section className="chart-section">
      <button
        type="button"
        className="chart-section-head"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {title}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path
            d={open ? 'M3 7.5 6 4.5 9 7.5' : 'M3 4.5 6 7.5 9 4.5'}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
      </button>
      {open ? (
        <div id={id} className="chart-section-body">
          {children}
        </div>
      ) : null}
    </section>
  );
}

export function ChartEditor() {
  const editor = useEditor();
  const id = useSelectedChart();
  const view = useCharts().find((v) => v.chart.id === id);
  const [tab, setTab] = useState<'setup' | 'customize'>('setup');
  const aside = useRef<HTMLElement>(null);
  const tabs = useId();

  // Without its chart (deleted, or on another sheet), the editor closes.
  useEffect(() => {
    if (view === undefined) closePanel();
  }, [view]);

  // Beside the grid, from the formula bar down.
  useLayoutEffect(() => {
    const el = aside.current;
    const bar = el?.closest('.editor')?.querySelector('.formula');
    if (el && bar) el.style.top = `${bar.getBoundingClientRect().top}px`;
  });

  if (view === undefined || id === undefined) return null;
  const { chart, data } = view;
  const { spec } = chart;
  const { sheets, sheet } = editor;
  const update = (next: ChartSpec) => editor.apply({ type: 'updateChart', chart: id, spec: next });
  const text = (range: DataRange) => rangeText(range, sheets, sheet);
  const parse = (input: string) =>
    parseRange(input, sheets, sheet, (s) => {
      const layout = editor.workbook.layout(s);
      return { rows: layout.rowCount, columns: layout.columnCount };
    });
  const refuse = (input: string) =>
    editor.setError({ operation: 'updateChart', message: `"${input}" is not a range of cells.` });
  const whole = specRange(spec);
  const cut = cutOf(spec);
  const names = 'error' in data ? undefined : data;
  // A pie's labels are its slices' names: Sheets calls them Label, not X-axis.
  const axis = spec.kind === 'pie' || spec.kind === 'doughnut' ? 'Label' : 'X-axis';
  const nameOf = (i: number) => (names ? seriesName(names, i) : `Series ${i + 1}`);

  const setup = (
    <>
      <Row label="Chart type">
        <Select
          label="Chart type"
          value={typeOf(spec)}
          options={TYPES.map((t) => [t.value, t.label] as const)}
          onChange={(value) => {
            const type = TYPES.find((t) => t.value === value);
            if (type) update({ ...spec, kind: type.kind, stacking: type.stacking });
          }}
        />
      </Row>
      {STACKABLE.includes(spec.kind) ? (
        <Row label="Stacking">
          <Select<Stacking>
            label="Stacking"
            value={spec.stacking ?? 'none'}
            options={[
              ['none', 'None'],
              ['stacked', 'Standard'],
              ['percent', '100%'],
            ]}
            onChange={(stacking) => update({ ...spec, stacking })}
          />
        </Row>
      ) : null}
      <Row label="Data range">
        <Field
          label="Data range"
          value={whole ? text(whole) : ''}
          placeholder="A1:B10"
          onCommit={(input) => {
            const range = parse(input);
            if (range === undefined) refuse(input);
            else update(recut(spec, range, cut));
          }}
        />
      </Row>
      <Row label={axis}>
        {spec.labels ? (
          <div className="chart-line">
            <Field
              label={`${axis} range`}
              value={text(spec.labels)}
              onCommit={(input) => {
                const range = parse(input);
                if (range === undefined) refuse(input);
                else update({ ...spec, labels: range });
              }}
            />
            <button
              type="button"
              className="chart-icon-button"
              aria-label={`Remove ${axis}`}
              onClick={() => {
                const { labels: _, ...rest } = spec;
                update(rest);
              }}
            >
              <Cross />
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="chart-add"
            onClick={() => {
              if (whole) update(recut(spec, whole, { ...cut, labels: true }));
            }}
            disabled={whole === undefined}
          >
            Add {axis}
          </button>
        )}
      </Row>
      <Row label="Series">
        <ul className="chart-series" aria-label="Series">
          {spec.series.map((s, i) => (
            <li key={i} className="chart-line" aria-label={nameOf(i)}>
              <span className="chart-swatch" style={{ background: seriesColor(spec, i) }} />
              <Field
                label={`${nameOf(i)} range`}
                value={text(s.range)}
                onCommit={(input) => {
                  const range = parse(input);
                  if (range === undefined) return refuse(input);
                  update({
                    ...spec,
                    series: spec.series.map((old, j) => (j === i ? { ...old, range } : old)),
                  });
                }}
              />
              <button
                type="button"
                className="chart-icon-button"
                aria-label={`Remove ${nameOf(i)}`}
                onClick={() => update({ ...spec, series: spec.series.filter((_, j) => j !== i) })}
              >
                <Cross />
              </button>
            </li>
          ))}
        </ul>
        <Field
          key={spec.series.length}
          label="Add series"
          value=""
          placeholder="Add series: range such as C1:C10"
          onCommit={(input) => {
            if (input.trim() === '') return;
            const range = parse(input);
            if (range === undefined) refuse(input);
            else update({ ...spec, series: [...spec.series, { range }] });
          }}
        />
      </Row>
      {whole ? (
        <div className="chart-checks">
          <Check
            label="Switch rows / columns"
            checked={!cut.byColumns}
            onChange={(on) => update(recut(spec, whole, { ...cut, byColumns: !on }))}
          />
          <Check
            label={
              cut.byColumns
                ? `Use row ${whole.range.startRow + 1} as headers`
                : `Use column ${columnName(whole.range.startCol)} as headers`
            }
            checked={cut.header}
            onChange={(header) => update({ ...spec, header })}
          />
          <Check
            label={
              cut.byColumns
                ? `Use column ${columnName(whole.range.startCol)} as labels`
                : `Use row ${whole.range.startRow + 1} as labels`
            }
            checked={cut.labels}
            onChange={(labels) => update(recut(spec, whole, { ...cut, labels }))}
          />
        </div>
      ) : null}
    </>
  );

  return (
    <aside ref={aside} className="chart-editor" aria-label="Chart editor" {...{ [CHART_UI]: '' }}>
      <header className="chart-editor-head">
        <h2>Chart editor</h2>
        <button
          type="button"
          className="chart-icon-button"
          aria-label="Close chart editor"
          onClick={() => {
            leaveChart('chart');
            editor.focusGrid();
          }}
        >
          <Cross />
        </button>
      </header>
      <div className="chart-tabs" role="tablist" aria-label="Chart editor">
        {(['setup', 'customize'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`${tabs}-${t}`}
            aria-selected={tab === t}
            aria-controls={`${tabs}-panel`}
            onClick={() => setTab(t)}
          >
            {t === 'setup' ? 'Setup' : 'Customize'}
          </button>
        ))}
      </div>
      <div
        className="chart-editor-body"
        role="tabpanel"
        id={`${tabs}-panel`}
        aria-labelledby={`${tabs}-${tab}`}
      >
        {tab === 'setup' ? setup : <Customize spec={spec} update={update} nameOf={nameOf} />}
      </div>
    </aside>
  );
}

type SeriesPatch = { [K in keyof ChartSeries]?: ChartSeries[K] | undefined };

function Customize({
  spec,
  update,
  nameOf,
}: {
  spec: ChartSpec;
  update: (spec: ChartSpec) => boolean;
  nameOf: (i: number) => string;
}) {
  const [title, setTitle] = useState<TitleKey>('title');
  const [series, setSeries] = useState(0);
  const at = Math.min(series, Math.max(0, spec.series.length - 1));
  const current = spec.series[at];
  const axes =
    spec.kind === 'column' || spec.kind === 'line' || spec.kind === 'area' || spec.kind === 'combo';
  const setSeriesField = (patch: SeriesPatch) =>
    update({
      ...spec,
      series: spec.series.map((s, i) => {
        if (i !== at) return s;
        const next = { ...s, ...patch };
        for (const key of Object.keys(patch) as (keyof SeriesPatch)[])
          if (patch[key] === undefined) delete next[key];
        return next as ChartSeries;
      }),
    });

  return (
    <>
      <Section title="Chart style">
        <Row label="Background color">
          <ColorButton
            label="Background color"
            value={spec.background}
            onPick={(color) => {
              const { background: _, ...rest } = spec;
              update(color === null ? rest : { ...spec, background: color });
            }}
          />
        </Row>
      </Section>
      <Section title="Chart & axis titles">
        <Select label="Title type" value={title} options={TITLES} onChange={setTitle} />
        <Row label="Title text">
          <Field
            label="Title text"
            value={spec[title] ?? ''}
            onCommit={(input) => {
              const next = { ...spec };
              if (input.trim() === '') delete next[title];
              else next[title] = input;
              update(next);
            }}
          />
        </Row>
      </Section>
      {spec.series.length > 0 && current ? (
        <Section title="Series">
          <Select
            label="Series to customize"
            value={String(at)}
            options={spec.series.map((_, i) => [String(i), nameOf(i)] as const)}
            onChange={(v) => setSeries(Number(v))}
          />
          <Row label="Color">
            <ColorButton
              label="Series color"
              value={current.color ?? seriesColor(spec, at)}
              onPick={(color) => setSeriesField({ color: color ?? undefined })}
            />
          </Row>
          {spec.kind === 'combo' ? (
            <Row label="Type">
              <Select<SeriesKind>
                label="Series type"
                value={current.kind ?? (at === 0 ? 'column' : 'line')}
                options={[
                  ['column', 'Column'],
                  ['line', 'Line'],
                  ['area', 'Area'],
                ]}
                onChange={(kind) => setSeriesField({ kind })}
              />
            </Row>
          ) : null}
          {axes ? (
            <Row label="Axis">
              <Select
                label="Axis"
                value={current.rightAxis ? 'right' : 'left'}
                options={[
                  ['left', 'Left axis'],
                  ['right', 'Right axis'],
                ]}
                onChange={(side) => setSeriesField({ rightAxis: side === 'right' })}
              />
            </Row>
          ) : null}
        </Section>
      ) : null}
      <Section title="Legend">
        <Row label="Position">
          <Select
            label="Legend position"
            value={spec.legend ?? 'auto'}
            options={LEGENDS}
            onChange={(legend) => update({ ...spec, legend })}
          />
        </Row>
      </Section>
    </>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="chart-check">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      {label}
    </label>
  );
}

function Cross() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path
        d="M3.5 3.5l7 7M10.5 3.5l-7 7"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function columnName(col: number) {
  return toA1(0, col).slice(0, -1);
}
