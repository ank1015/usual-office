// A chart drawn in SVG from its spec and its data: titles, legend, axes with round ticks in the
// data's number format, gridlines, and the marks (bars, lines, areas, points, slices). Each
// mark is an image named by its label, series and value, which the pointer shows as a tooltip.

import {
  type Chart,
  type ChartData,
  type ChartSpec,
  formatNumber,
  type LegendPosition,
  type NumberFormat,
  type SeriesKind,
} from '@usual-office/core';
import type { ReactNode } from 'react';

import { lineStartsAtZero, linear, type NiceScale, niceScale, tickCount } from './scale.ts';

/** The series' colours when the spec sets none: the app's green first, then calm hues. */
export const SERIES_COLORS = [
  '#1f6f43',
  '#3b7dd8',
  '#e3a23b',
  '#d0533f',
  '#7a5fb3',
  '#2fa39a',
  '#c45d8f',
  '#7d8b3a',
  '#5f6368',
  '#9c6b3f',
];

export const FONT = 'Inter, system-ui, sans-serif';
const INK = '#202124';
const MUTED = '#5f6368';
const GRID = '#e8eaed';
const AXIS = '#9aa0a6';

/** Number formats of the data: of each series' values and of the labels. */
export type ChartFormats = {
  series: (NumberFormat | undefined)[];
  labels: NumberFormat | undefined;
};

/** The mark under the pointer, and where its tooltip goes, in the chart's pixels. */
export type Hover = { series: number; point: number; x: number; y: number };

type Props = {
  chart: Pick<Chart, 'spec' | 'width' | 'height'>;
  data: ChartData | { error: string };
  formats: ChartFormats;
  hover?: Hover | undefined;
  onHover?: (hover: Hover | undefined) => void;
};

/** A value of the data: `null` (or absent) is a cell that is not a number. */
export function isNumber(v: number | null | undefined): v is number {
  return typeof v === 'number';
}

let context: CanvasRenderingContext2D | null | undefined;

/** How wide a text is drawn, in pixels. */
export function textWidth(text: string, size: number, weight = 400): number {
  if (context === undefined) {
    context =
      typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  }
  if (context === null) return text.length * size * 0.56;
  context.font = `${weight} ${size}px ${FONT}`;
  return context.measureText(text).width;
}

/** The text cut with an ellipsis to fit a width. */
function fit(text: string, width: number, size: number, weight = 400) {
  if (textWidth(text, size, weight) <= width) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (textWidth(`${text.slice(0, mid)}…`, size, weight) <= width) low = mid;
    else high = mid - 1;
  }
  return low === 0 ? '' : `${text.slice(0, low)}…`;
}

export function seriesColor(spec: ChartSpec, index: number) {
  return spec.series[index]?.color ?? SERIES_COLORS[index % SERIES_COLORS.length] ?? INK;
}

export function seriesName(data: ChartData, index: number) {
  return data.series[index]?.name || `Series ${index + 1}`;
}

/** How a series is drawn. */
function kindOf(spec: ChartSpec, data: ChartData, index: number): SeriesKind | 'point' {
  switch (spec.kind) {
    case 'combo':
      return data.series[index]?.kind ?? (index === 0 ? 'column' : 'line');
    case 'line':
      return 'line';
    case 'area':
      return 'area';
    case 'scatter':
      return 'point';
    default:
      return 'column';
  }
}

const isPie = (spec: ChartSpec) => spec.kind === 'pie' || spec.kind === 'doughnut';

/** Where Auto puts the legend: right of a pie, on top of several series, else none. */
function legendAt(spec: ChartSpec, data: ChartData): LegendPosition {
  const at = spec.legend ?? 'auto';
  if (at !== 'auto') return at;
  if (isPie(spec)) return 'right';
  return data.series.length > 1 ? 'top' : 'none';
}

type LegendItem = { label: string; color: string; line: boolean };

function Legend({
  items,
  at,
  box,
}: {
  items: LegendItem[];
  at: LegendPosition;
  box: { left: number; top: number; width: number; height: number };
}) {
  const size = 12;
  if (at === 'left' || at === 'right') {
    const rows = Math.max(1, Math.floor(box.height / 20));
    const shown = items.slice(0, rows);
    const startY = box.top + Math.max(0, (box.height - shown.length * 20) / 2);
    return (
      <g role="list" aria-label="Legend">
        {shown.map((item, i) => (
          <g key={i} role="listitem" aria-label={item.label}>
            <LegendKey item={item} x={box.left} y={startY + i * 20 + 10} />
            <text x={box.left + 16} y={startY + i * 20 + 14} fontSize={size} fill={INK}>
              {fit(item.label, box.width - 18, size)}
            </text>
          </g>
        ))}
      </g>
    );
  }
  // In a row, centred (or right-aligned inside the plot); what does not fit is left out.
  const widths = items.map((item) => 16 + Math.min(textWidth(item.label, size), 160) + 14);
  let total = 0;
  let count = 0;
  for (const w of widths) {
    if (total + w > box.width && count > 0) break;
    total += w;
    count++;
  }
  const start = at === 'inside' ? box.left + box.width - total : box.left + (box.width - total) / 2;
  const lefts = widths.map((_, i) => start + widths.slice(0, i).reduce((a, b) => a + b, 0));
  const y = box.top + box.height / 2;
  return (
    <g role="list" aria-label="Legend">
      {items.slice(0, count).map((item, i) => {
        const at0 = lefts[i] ?? start;
        return (
          <g key={i} role="listitem" aria-label={item.label}>
            <LegendKey item={item} x={at0} y={y} />
            <text x={at0 + 16} y={y + 4} fontSize={size} fill={INK}>
              {fit(item.label, 160, size)}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function LegendKey({ item, x, y }: { item: LegendItem; x: number; y: number }) {
  return item.line ? (
    <line x1={x} x2={x + 12} y1={y} y2={y} stroke={item.color} strokeWidth={2} />
  ) : (
    <rect x={x + 1} y={y - 5} width={10} height={10} rx={2} fill={item.color} />
  );
}

/** A frame's text in the middle of the chart: no data, or data that cannot be read. */
function Message({ text, x, y }: { text: string; x: number; y: number }) {
  return (
    <text x={x} y={y} textAnchor="middle" fontSize={13} fill={MUTED}>
      {text}
    </text>
  );
}

type Box = { left: number; top: number; right: number; bottom: number };

export function ChartSvg({ chart, data, formats, hover, onHover }: Props) {
  const { spec, width, height } = chart;
  const background = spec.background ?? '#ffffff';
  const children: ReactNode[] = [];
  const box: Box = { left: 16, top: 12, right: width - 16, bottom: height - 12 };

  if (spec.title) {
    children.push(
      <text key="title" x={box.left} y={box.top + 16} fontSize={15} fontWeight={500} fill={INK}>
        {fit(spec.title, box.right - box.left, 15, 500)}
      </text>,
    );
    box.top += 26;
  }
  if (spec.subtitle) {
    children.push(
      <text key="subtitle" x={box.left} y={box.top + 12} fontSize={12} fill={MUTED}>
        {fit(spec.subtitle, box.right - box.left, 12)}
      </text>,
    );
    box.top += 20;
  }
  if (spec.title || spec.subtitle) box.top += 4;

  const center = { x: width / 2, y: (box.top + box.bottom) / 2 };
  let body: ReactNode;
  if ('error' in data) {
    body = <Message text="This chart's data can't be read" {...center} />;
  } else {
    body = (
      <Plot spec={spec} data={data} formats={formats} box={box} hover={hover} onHover={onHover} />
    );
  }

  const name = spec.title || 'Chart';
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fontFamily={FONT}
      aria-label={name}
      role="group"
      onPointerLeave={() => onHover?.(undefined)}
    >
      <rect width={width} height={height} fill={background} />
      {children}
      {body}
    </svg>
  );
}

function formatValue(value: number, format: NumberFormat | undefined) {
  return formatNumber(value, format).text;
}

/** The labels as shown: numbers and dates in the labels' format. */
export function labelTexts(data: ChartData, formats: ChartFormats) {
  return data.labels.map((label, i) => {
    const x = data.x[i];
    return !isNumber(x) || formats.labels === undefined ? label : formatValue(x, formats.labels);
  });
}

type PlotProps = {
  spec: ChartSpec;
  data: ChartData;
  formats: ChartFormats;
  box: Box;
  hover: Hover | undefined;
  onHover: ((hover: Hover | undefined) => void) | undefined;
};

function Plot(props: PlotProps) {
  const { spec, data, box } = props;
  const labels = labelTexts(data, props.formats);
  const center = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
  const numbers = data.series.flatMap((s) => s.values.filter(isNumber));
  if (data.series.length === 0 || numbers.length === 0) {
    return <Message text="No data" {...center} />;
  }
  const at = legendAt(spec, data);
  const items: LegendItem[] = isPie(spec)
    ? labels.map((label, i) => ({
        label,
        color: SERIES_COLORS[i % SERIES_COLORS.length] ?? INK,
        line: false,
      }))
    : data.series.map((_, i) => ({
        label: seriesName(data, i),
        color: seriesColor(spec, i),
        line: ['line'].includes(kindOf(spec, data, i)),
      }));
  const plot = { ...box };
  let legend: ReactNode = null;
  if (at === 'top' || at === 'bottom') {
    const top = at === 'top' ? plot.top : plot.bottom - 20;
    legend = (
      <Legend
        items={items}
        at={at}
        box={{ left: plot.left, top, width: plot.right - plot.left, height: 20 }}
      />
    );
    if (at === 'top') plot.top += 28;
    else plot.bottom -= 28;
  } else if (at === 'left' || at === 'right') {
    const w = Math.min(
      (plot.right - plot.left) / 3,
      Math.max(...items.map((i) => textWidth(i.label, 12))) + 22,
    );
    const left = at === 'left' ? plot.left : plot.right - w;
    legend = (
      <Legend
        items={items}
        at={at}
        box={{ left, top: plot.top, width: w, height: plot.bottom - plot.top }}
      />
    );
    if (at === 'left') plot.left += w + 12;
    else plot.right -= w + 12;
  }
  const marks = isPie(spec) ? (
    <Pie {...props} labels={labels} box={plot} />
  ) : (
    <Axes {...props} labels={labels} box={plot} />
  );
  return (
    <>
      {marks}
      {at === 'inside' ? (
        <Legend
          items={items}
          at="inside"
          box={{ left: plot.left, top: plot.top, width: plot.right - plot.left - 8, height: 20 }}
        />
      ) : (
        legend
      )}
      <Tooltip {...props} labels={labels} />
    </>
  );
}

function Tooltip({ spec, data, formats, hover, labels, box }: PlotProps & { labels: string[] }) {
  if (hover === undefined) return null;
  const value = data.series[hover.series]?.values[hover.point];
  if (!isNumber(value)) return null;
  const pie = isPie(spec);
  const title = labels[hover.point] ?? '';
  const line = pie
    ? `${formatValue(value, formats.series[0])} (${percentOf(data, hover.point)})`
    : `${seriesName(data, hover.series)}: ${formatValue(value, formats.series[hover.series])}`;
  const w = Math.max(textWidth(title, 12, 600), textWidth(line, 12)) + 20;
  const h = 44;
  const x = Math.min(Math.max(hover.x - w / 2, 4), box.right + 12 - w);
  const above = hover.y - h - 10;
  const y = above < 4 ? hover.y + 12 : above;
  return (
    <g role="tooltip" pointerEvents="none">
      <rect x={x} y={y} width={w} height={h} rx={4} fill="#ffffff" stroke="#dadce0" />
      <text x={x + 10} y={y + 18} fontSize={12} fontWeight={600} fill={INK}>
        {title}
      </text>
      <text x={x + 10} y={y + 35} fontSize={12} fill={MUTED}>
        {line}
      </text>
    </g>
  );
}

function percentOf(data: ChartData, point: number) {
  const values = data.series[0]?.values ?? [];
  const total = values.reduce<number>((sum, v) => sum + (isNumber(v) && v > 0 ? v : 0), 0);
  const v = values[point] ?? 0;
  return `${total > 0 ? ((100 * (v ?? 0)) / total).toFixed(1) : '0'}%`;
}

/** A pie or doughnut of the first series, from twelve o'clock, clockwise. */
function Pie({
  spec,
  data,
  box,
  labels,
  hover,
  onHover,
  formats,
}: PlotProps & { labels: string[] }) {
  const values = data.series[0]?.values ?? [];
  const total = values.reduce<number>((sum, v) => sum + (isNumber(v) && v > 0 ? v : 0), 0);
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  const r = Math.max(0, Math.min(box.right - box.left, box.bottom - box.top) / 2 - 4);
  if (total <= 0 || r <= 0) return <Message text="No data" x={cx} y={cy} />;
  const inner = spec.kind === 'doughnut' ? r * 0.5 : 0;
  const point = (a: number, radius: number) =>
    [cx + radius * Math.sin(a), cy - radius * Math.cos(a)] as const;
  let angle = 0;
  const slices: ReactNode[] = [];
  values.forEach((v, i) => {
    if (!isNumber(v) || v <= 0) return;
    const sweep = (v / total) * Math.PI * 2;
    const start = angle;
    angle += sweep;
    const color = SERIES_COLORS[i % SERIES_COLORS.length] ?? INK;
    const large = sweep > Math.PI ? 1 : 0;
    let d: string;
    if (sweep >= Math.PI * 2 - 1e-9) {
      // One slice is a whole circle (two arcs: one arc cannot end where it starts).
      d = `M${cx} ${cy - r}A${r} ${r} 0 1 1 ${cx} ${cy + r}A${r} ${r} 0 1 1 ${cx} ${cy - r}Z`;
      if (inner > 0)
        d += `M${cx} ${cy - inner}A${inner} ${inner} 0 1 0 ${cx} ${cy + inner}A${inner} ${inner} 0 1 0 ${cx} ${cy - inner}Z`;
    } else {
      const [x0, y0] = point(start, r);
      const [x1, y1] = point(angle, r);
      if (inner > 0) {
        const [x2, y2] = point(angle, inner);
        const [x3, y3] = point(start, inner);
        d = `M${x0} ${y0}A${r} ${r} 0 ${large} 1 ${x1} ${y1}L${x2} ${y2}A${inner} ${inner} 0 ${large} 0 ${x3} ${y3}Z`;
      } else {
        d = `M${cx} ${cy}L${x0} ${y0}A${r} ${r} 0 ${large} 1 ${x1} ${y1}Z`;
      }
    }
    const mid = start + sweep / 2;
    const [tx, ty] = point(mid, inner > 0 ? (r + inner) / 2 : r * 0.62);
    const share = v / total;
    const label = labels[i] ?? '';
    slices.push(
      <g key={i}>
        <path
          d={d}
          fill={color}
          stroke="#ffffff"
          strokeWidth={1}
          fillRule="evenodd"
          role="img"
          aria-label={`${label}: ${formatValue(v, formats.series[0])}`}
          opacity={hover && hover.point !== i ? 0.85 : 1}
          onPointerEnter={() => onHover?.({ series: 0, point: i, x: tx, y: ty })}
        />
        {share >= 0.05 ? (
          <text
            x={tx}
            y={ty + 4}
            textAnchor="middle"
            fontSize={11}
            fill="#ffffff"
            pointerEvents="none"
          >
            {`${(share * 100).toFixed(1)}%`}
          </text>
        ) : null}
      </g>,
    );
  });
  return <g>{slices}</g>;
}

type Stack = { from: number; to: number };

/** Each series' bar or band per point: from where to where on its axis. */
function stacks(spec: ChartSpec, data: ChartData, members: number[]): (Stack | null)[][] {
  const stacking =
    spec.kind === 'combo' || spec.kind === 'scatter' ? 'none' : (spec.stacking ?? 'none');
  const points = data.labels.length;
  const out: (Stack | null)[][] = data.series.map(() => Array<Stack | null>(points).fill(null));
  if (stacking === 'none') {
    for (const s of members) {
      data.series[s]?.values.forEach((v, p) => {
        const row = out[s];
        if (row && isNumber(v)) row[p] = { from: 0, to: v };
      });
    }
    return out;
  }
  for (let p = 0; p < points; p++) {
    let up = 0;
    let down = 0;
    const total = members.reduce((sum, s) => sum + Math.abs(data.series[s]?.values[p] ?? 0), 0);
    for (const s of members) {
      const raw = data.series[s]?.values[p];
      const row = out[s];
      if (!isNumber(raw) || row === undefined) continue;
      const v = stacking === 'percent' ? (total === 0 ? 0 : raw / total) : raw;
      if (v >= 0) {
        row[p] = { from: up, to: up + v };
        up += v;
      } else {
        row[p] = { from: down, to: down + v };
        down += v;
      }
    }
  }
  return out;
}

/** The lowest and highest ends of the bars (or bands) of some series. */
function rangeOf(members: number[], st: (Stack | null)[][]) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of members)
    for (const v of st[s] ?? []) {
      if (v === null) continue;
      lo = Math.min(lo, v.from, v.to);
      hi = Math.max(hi, v.from, v.to);
    }
  return [lo, hi] as const;
}

const firstOf = (members: number[]) => members[0] ?? 0;

function tickWidth(scale: NiceScale, format: NumberFormat | undefined) {
  return Math.max(...scale.ticks.map((t) => textWidth(formatValue(t, format), 11)));
}

const PERCENT: NumberFormat = { kind: 'percent', pattern: '0%' };

function ValueAxis({
  scale,
  at,
  side,
  format,
  length,
  vertical,
  start,
  anchor = 'end',
}: {
  anchor?: 'start' | 'end';
  scale: NiceScale;
  at: (v: number) => number;
  side: number;
  format: NumberFormat | undefined;
  length: number;
  vertical: boolean;
  start: number;
}) {
  return (
    <g fontSize={11} fill={MUTED}>
      {scale.ticks.map((t) => {
        const p = at(t);
        const text = formatValue(t, format);
        return vertical ? (
          <g key={t}>
            {length > 0 ? (
              <line x1={start} x2={start + length} y1={p} y2={p} stroke={GRID} strokeWidth={1} />
            ) : null}
            <text x={side} y={p + 4} textAnchor={anchor}>
              {text}
            </text>
          </g>
        ) : (
          <g key={t}>
            <line x1={p} x2={p} y1={start} y2={start + length} stroke={GRID} strokeWidth={1} />
            <text x={p} y={side} textAnchor="middle">
              {text}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** Charts with axes: column, bar, line, area, scatter and combo. */
function Axes({
  spec,
  data,
  formats,
  box,
  labels,
  hover,
  onHover,
}: PlotProps & { labels: string[] }) {
  const out: ReactNode[] = [];
  const plot = { ...box };
  const bar = spec.kind === 'bar';
  const scatter = spec.kind === 'scatter';
  const stacking = spec.kind === 'combo' || scatter ? 'none' : (spec.stacking ?? 'none');
  const percent = stacking === 'percent';
  const hasRight = !bar && !scatter && data.series.some((s) => s.rightAxis);
  const leftMembers = data.series
    .map((_, i) => i)
    .filter((i) => !(hasRight && data.series[i]?.rightAxis));
  const rightMembers = hasRight
    ? data.series.map((_, i) => i).filter((i) => data.series[i]?.rightAxis)
    : [];

  // Axis titles take their room first.
  const xTitle = spec.xAxisTitle;
  const yTitle = spec.yAxisTitle;
  if (xTitle) {
    out.push(
      <text
        key="x-title"
        x={(plot.left + plot.right) / 2}
        y={plot.bottom - 2}
        textAnchor="middle"
        fontSize={12}
        fill={INK}
      >
        {xTitle}
      </text>,
    );
    plot.bottom -= 22;
  }
  if (yTitle) {
    const y = (plot.top + plot.bottom) / 2;
    out.push(
      <text
        key="y-title"
        x={plot.left + 10}
        y={y}
        textAnchor="middle"
        fontSize={12}
        fill={INK}
        transform={`rotate(-90 ${plot.left + 10} ${y})`}
      >
        {yTitle}
      </text>,
    );
    plot.left += 22;
  }

  const kinds = data.series.map((_, i) => kindOf(spec, data, i));
  const columnSeries = kinds.flatMap((k, i) => (k === 'column' ? [i] : []));
  const stacked = (members: number[]) => stacks(spec, data, members);
  const leftStacks = stacked(leftMembers);
  const rightStacks = stacked(rightMembers);
  const zeroFor = (members: number[], lo: number, hi: number) =>
    stacking !== 'none' || members.some((s) => kinds[s] === 'column' || kinds[s] === 'area')
      ? true
      : lineStartsAtZero(lo, hi);
  const valueLength = bar ? plot.right - plot.left : plot.bottom - plot.top - 20;
  const scaleOf = (members: number[], st: (Stack | null)[][]) => {
    const [lo, hi] = rangeOf(members, st);
    if (lo === Infinity) return niceScale(0, 1, tickCount(valueLength));
    if (percent) return niceScale(Math.min(0, lo), Math.max(hi, 0), tickCount(valueLength));
    return niceScale(lo, hi, tickCount(valueLength), zeroFor(members, lo, hi));
  };
  const left = scaleOf(leftMembers, leftStacks);
  const right = hasRight ? scaleOf(rightMembers, rightStacks) : undefined;
  const leftFormat = percent ? PERCENT : formats.series[firstOf(leftMembers)];
  const rightFormat = percent ? PERCENT : formats.series[firstOf(rightMembers)];

  // Scatter: x is a value axis too.
  const xs = data.x.filter(isNumber);
  const xScale = scatter
    ? niceScale(
        xs.length ? Math.min(...xs) : 0,
        xs.length ? Math.max(...xs) : 1,
        tickCount(plot.right - plot.left),
        false,
      )
    : undefined;

  const points = labels.length;
  if (bar) {
    // Labels on the left, values along the bottom.
    const labelWidth = Math.min(
      (plot.right - plot.left) / 3,
      Math.max(0, ...labels.map((l) => textWidth(l, 11))) + 8,
    );
    plot.left += labelWidth;
    plot.bottom -= 18;
    plot.right -= tickWidth(left, leftFormat) / 2;
  } else {
    plot.left += tickWidth(left, leftFormat) + 8;
    if (right) plot.right -= tickWidth(right, rightFormat) + 8;
    else if (scatter && xScale) plot.right -= tickWidth(xScale, formats.labels) / 2;
    plot.bottom -= 20;
  }
  plot.top += 6;
  if (plot.right - plot.left < 10 || plot.bottom - plot.top < 10) return <g>{out}</g>;

  const plotW = plot.right - plot.left;
  const plotH = plot.bottom - plot.top;
  const yAt = bar
    ? linear([left.min, left.max], [plot.left, plot.right])
    : linear([left.min, left.max], [plot.bottom, plot.top]);
  const yRight = right ? linear([right.min, right.max], [plot.bottom, plot.top]) : undefined;
  const band = (bar ? plotH : plotW) / Math.max(1, points);
  const centerOf = (p: number) => (bar ? plot.top : plot.left) + band * (p + 0.5);
  const xAt = xScale ? linear([xScale.min, xScale.max], [plot.left, plot.right]) : undefined;

  // Gridlines and value ticks.
  if (bar) {
    out.push(
      <ValueAxis
        key="values"
        scale={left}
        at={yAt}
        side={plot.bottom + 15}
        format={leftFormat}
        length={plotH}
        vertical={false}
        start={plot.top}
      />,
    );
  } else {
    out.push(
      <ValueAxis
        key="values"
        scale={left}
        at={yAt}
        side={plot.left - 8}
        format={leftFormat}
        length={plotW}
        vertical
        start={plot.left}
      />,
    );
    if (right && yRight)
      out.push(
        <ValueAxis
          key="right-values"
          scale={right}
          at={yRight}
          side={plot.right + 8}
          format={rightFormat}
          length={0}
          vertical
          start={plot.right}
          anchor="start"
        />,
      );
  }
  if (xScale && xAt) {
    out.push(
      <g key="x-values" fontSize={11} fill={MUTED}>
        {xScale.ticks.map((t) => (
          <g key={t}>
            <line x1={xAt(t)} x2={xAt(t)} y1={plot.top} y2={plot.bottom} stroke={GRID} />
            <text x={xAt(t)} y={plot.bottom + 15} textAnchor="middle">
              {formatValue(t, formats.labels)}
            </text>
          </g>
        ))}
      </g>,
    );
  }

  // Category labels, every one that fits.
  if (!scatter) {
    const widest = Math.max(0, ...labels.map((l) => textWidth(l, 11)));
    const every = bar
      ? Math.max(1, Math.ceil(14 / band))
      : Math.max(1, Math.ceil((widest + 8) / band));
    const room = bar ? plot.left - box.left - 8 - (yTitle ? 22 : 0) : band * every - 4;
    out.push(
      <g key="labels" fontSize={11} fill={MUTED}>
        {labels.map((label, p) =>
          p % every !== 0 ? null : bar ? (
            <text key={p} x={plot.left - 8} y={centerOf(p) + 4} textAnchor="end">
              {fit(label, room, 11)}
            </text>
          ) : (
            <text key={p} x={centerOf(p)} y={plot.bottom + 15} textAnchor="middle">
              {fit(label, room, 11)}
            </text>
          ),
        )}
      </g>,
    );
  }

  // The marks: columns (or bars) first, then areas, lines and points over them.
  const hovering = (s: number, p: number) => hover?.series === s && hover.point === p;
  const name = (s: number, p: number, v: number) =>
    `${scatter ? formatValue(data.x[p] ?? 0, formats.labels) : (labels[p] ?? '')}, ${seriesName(data, s)}: ${formatValue(v, formats.series[s])}`;
  const axisOf = (s: number) => (hasRight && data.series[s]?.rightAxis && yRight ? yRight : yAt);
  const stackOf = (s: number) =>
    (hasRight && data.series[s]?.rightAxis ? rightStacks : leftStacks)[s] ?? [];

  const slots = stacking === 'none' ? columnSeries.length : 1;
  const group = band * (slots > 1 ? 0.75 : 0.6);
  const barSize = group / Math.max(1, slots);
  columnSeries.forEach((s, slot) => {
    const at = axisOf(s);
    const color = seriesColor(spec, s);
    stackOf(s).forEach((st, p) => {
      const v = data.series[s]?.values[p];
      if (st === null || st === undefined || !isNumber(v)) return;
      const start = centerOf(p) - group / 2 + (stacking === 'none' ? slot * barSize : 0);
      const a = at(st.from);
      const b = at(st.to);
      const lo = Math.min(a, b);
      const size = Math.max(Math.abs(b - a), v === 0 ? 0 : 1);
      const [x, y, w, h] = bar
        ? [lo, start, size, Math.max(1, barSize - 1)]
        : [start, lo, Math.max(1, barSize - 1), size];
      out.push(
        <rect
          key={`c${s}:${p}`}
          x={x}
          y={y}
          width={w}
          height={h}
          fill={color}
          opacity={hover && !hovering(s, p) ? 0.8 : 1}
          role="img"
          aria-label={name(s, p, v)}
          onPointerEnter={() =>
            onHover?.({ series: s, point: p, x: bar ? x + w : x + w / 2, y: bar ? y + h / 2 : y })
          }
        />,
      );
    });
  });

  // The baseline (zero) over the columns: a thin axis.
  const zero = yAt(Math.max(left.min, Math.min(0, left.max)));
  out.push(
    bar ? (
      <line key="axis" x1={zero} x2={zero} y1={plot.top} y2={plot.bottom} stroke={AXIS} />
    ) : (
      <line key="axis" x1={plot.left} x2={plot.right} y1={zero} y2={zero} stroke={AXIS} />
    ),
  );

  const xOf = (p: number) => (xAt ? xAt(data.x[p] ?? 0) : centerOf(p));
  data.series.forEach((series, s) => {
    const kind = kinds[s];
    if (kind === 'column') return;
    const at = axisOf(s);
    const color = seriesColor(spec, s);
    const st = stackOf(s);
    const pointsOf = series.values.flatMap((v, p) => {
      if (!isNumber(v)) return [];
      if (xAt && !isNumber(data.x[p])) return [];
      const top = st[p]?.to ?? v;
      return [{ p, v, x: xOf(p), y: at(top), base: at(st[p]?.from ?? 0) }];
    });
    if (kind === 'line' || kind === 'area') {
      // A gap (a cell that is not a number) breaks the line, as in Sheets.
      const runs: (typeof pointsOf)[] = [];
      let last = -2;
      for (const pt of pointsOf) {
        const run = runs.at(-1);
        if (run === undefined || pt.p !== last + 1) runs.push([pt]);
        else run.push(pt);
        last = pt.p;
      }
      runs.forEach((run, r) => {
        const d = run.map((pt, i) => `${i ? 'L' : 'M'}${pt.x} ${pt.y}`).join('');
        if (kind === 'area' && run.length > 0) {
          const back = run
            .toReversed()
            .map((pt) => `L${pt.x} ${pt.base}`)
            .join('');
          out.push(<path key={`a${s}:${r}`} d={`${d}${back}Z`} fill={color} opacity={0.3} />);
        }
        out.push(
          <path
            key={`l${s}:${r}`}
            d={d}
            fill="none"
            stroke={color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />,
        );
      });
    }
    for (const pt of pointsOf) {
      const shown = kind === 'point' || hovering(s, pt.p) || pointsOf.length === 1;
      out.push(
        <circle
          key={`p${s}:${pt.p}`}
          cx={pt.x}
          cy={pt.y}
          r={kind === 'point' ? (hovering(s, pt.p) ? 5 : 3.5) : shown ? 4 : 8}
          fill={shown ? color : 'transparent'}
          stroke={shown && kind !== 'point' ? '#ffffff' : 'none'}
          strokeWidth={1.5}
          role="img"
          aria-label={name(s, pt.p, pt.v)}
          onPointerEnter={() => onHover?.({ series: s, point: pt.p, x: pt.x, y: pt.y })}
        />,
      );
    }
  });
  return <g>{out}</g>;
}
