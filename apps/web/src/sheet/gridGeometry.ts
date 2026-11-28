export const ROW_HEADER = 46;
export const COLUMN_HEADER = 21;
export const ADD_ROWS_HEIGHT = 38;
export const DEFAULT_ROW_HEIGHT = 21;
export const DEFAULT_COLUMN_WIDTH = 100;

// Keep the native scroll extent below browser layout limits. Larger sheets still use their
// real cell sizes in the rendered window; only their scrollbar travel is compressed.
export const MAX_SCROLL_EXTENT = 16_000_000;
// Keep just-scrolled-past cells mounted through a typical wheel step, within the ten-item budget.
const OVERSCAN_BEFORE = 8;
const OVERSCAN_AFTER = 2;

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** Index of the first entry that satisfies a monotone predicate, or the length. */
export function lowerBound(length: number, matches: (index: number) => boolean) {
  let low = 0;
  let high = length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (matches(mid)) high = mid;
    else low = mid + 1;
  }
  return low;
}

/** A run of hidden rows or columns, `start` to `end` inclusive. */
export type HiddenRun = { start: number; end: number };

function addToRuns(runs: HiddenRun[], index: number) {
  const run = runs.at(-1);
  if (run?.end === index - 1) run.end = index;
  else runs.push({ start: index, end: index });
}

/**
 * The pixel offset of any boundary, indexed by the cumulative deltas of the sized overrides.
 * A hidden row or column takes no space: its size is 0. So does a row a filter hides
 * (`filtered`), which is not hidden by hand: it is not among `hidden`, which can be shown again.
 */
export class GridAxis {
  readonly count: number;
  readonly defaultSize: number;
  /** The ones hidden by hand, as runs in order. */
  readonly hidden: HiddenRun[] = [];
  /** Those and the filtered ones: every one that takes no space, as runs in order. */
  readonly #skipped: HiddenRun[] = [];
  readonly #changes: { index: number; delta: number }[] = [];

  constructor(
    count: number,
    defaultSize: number,
    overrides: Iterable<
      readonly [number, number | undefined, (boolean | undefined)?, (boolean | undefined)?]
    >,
  ) {
    this.count = count;
    this.defaultSize = defaultSize;
    let delta = 0;
    for (const [index, given, hidden, filtered] of overrides) {
      if (index >= count) continue;
      if (hidden === true) addToRuns(this.hidden, index);
      const skipped = hidden === true || filtered === true;
      if (skipped) addToRuns(this.#skipped, index);
      const size = skipped ? 0 : given;
      if (size === undefined || size === defaultSize) continue;
      delta += size - defaultSize;
      this.#changes.push({ index, delta });
    }
  }

  /** The run of hidden (or filtered) ones that holds an index, if it is one of them. */
  #runAt(index: number) {
    const runs = this.#skipped;
    const run = runs[lowerBound(runs.length, (i) => (runs[i]?.end ?? Infinity) >= index)];
    return run !== undefined && run.start <= index ? run : undefined;
  }

  isHidden(index: number) {
    return this.#runAt(index) !== undefined;
  }

  /**
   * The nearest shown index from `index` on, going `direction` (1 or -1), or `undefined` when
   * every one that way is hidden.
   */
  shown(index: number, direction: 1 | -1): number | undefined {
    if (index < 0 || index >= this.count) return undefined;
    const run = this.#runAt(index);
    if (run === undefined) return index;
    return this.shown(direction > 0 ? run.end + 1 : run.start - 1, direction);
  }

  /** The nearest shown index to `index`: forward first, then back; `index` if none is shown. */
  nearestShown(index: number, direction: 1 | -1 = 1) {
    const at = clamp(index, 0, this.count - 1);
    return this.shown(at, direction) ?? this.shown(at, direction > 0 ? -1 : 1) ?? at;
  }

  /** The size of one row or column (0 when hidden). */
  size(index: number) {
    return this.offset(index + 1) - this.offset(index);
  }

  offset(index: number) {
    const next = lowerBound(
      this.#changes.length,
      (i) => (this.#changes[i]?.index ?? Infinity) >= index,
    );
    return index * this.defaultSize + (this.#changes[next - 1]?.delta ?? 0);
  }

  get total() {
    return this.offset(this.count);
  }

  at(pixel: number) {
    return lowerBound(this.count, (i) => this.offset(i + 1) > pixel);
  }

  window(start: number, length: number) {
    const first = Math.max(0, this.at(start) - OVERSCAN_BEFORE);
    const last = this.at(start + length);
    const end = Math.min(
      this.count,
      last + Number(this.offset(last) < start + length) + OVERSCAN_AFTER,
    );
    let offset = this.offset(first);
    return Array.from({ length: end - first }, (_, i) => {
      const index = first + i;
      const next = this.offset(index + 1);
      const item = { index, offset, size: next - offset };
      offset = next;
      return item;
    });
  }

  wholeRows(start: number, length: number) {
    const first = lowerBound(this.count, (i) => this.offset(i) >= start);
    const end = lowerBound(this.count, (i) => this.offset(i + 1) > start + length);
    return { first, count: Math.max(0, end - first) };
  }

  reveal(index: number, start: number, length: number) {
    const leading = this.offset(index);
    const trailing = this.offset(index + 1);
    if (trailing - leading > length) {
      return leading < start || leading >= start + length ? leading : start;
    }
    if (leading < start) return leading;
    return Math.max(start, trailing - length);
  }
}

/** The frozen rows and columns: how many, their full size, and the size shown (within the view). */
export type FrozenArea = {
  rows: number;
  columns: number;
  /** Their whole height and width, in pixels. */
  fullHeight: number;
  fullWidth: number;
  /** As much of that as the view shows, below and right of the headers. */
  height: number;
  width: number;
};

export function frozenArea(
  rows: GridAxis,
  cols: GridAxis,
  frozenRows: number,
  frozenColumns: number,
  view: { width: number; height: number },
): FrozenArea {
  const r = Math.min(frozenRows, rows.count);
  const c = Math.min(frozenColumns, cols.count);
  const fullHeight = rows.offset(r);
  const fullWidth = cols.offset(c);
  return {
    rows: r,
    columns: c,
    fullHeight,
    fullWidth,
    height: Math.min(fullHeight, Math.max(0, view.height - COLUMN_HEADER)),
    width: Math.min(fullWidth, Math.max(0, view.width - ROW_HEADER)),
  };
}

/**
 * The boundary nearest a point of the body (pixels from the end of the headers), as the count of
 * rows or columns before it. The frozen part does not scroll; the rest is `scroll` along.
 */
export function boundaryAt(axis: GridAxis, pixel: number, scroll: number, frozenShown: number) {
  const offset = pixel <= frozenShown ? pixel : pixel + scroll;
  const index = axis.at(offset);
  if (index >= axis.count) return axis.count;
  const start = axis.offset(index);
  const end = axis.offset(index + 1);
  return offset - start < end - offset ? index : index + 1;
}
