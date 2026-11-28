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

/** The pixel offset of any boundary, indexed by the cumulative deltas of the sized overrides. */
export class GridAxis {
  readonly count: number;
  readonly defaultSize: number;
  readonly #changes: { index: number; delta: number }[] = [];

  constructor(
    count: number,
    defaultSize: number,
    overrides: Iterable<readonly [number, number | undefined]>,
  ) {
    this.count = count;
    this.defaultSize = defaultSize;
    let delta = 0;
    for (const [index, size] of overrides) {
      if (size === undefined || size === defaultSize) continue;
      delta += size - defaultSize;
      this.#changes.push({ index, delta });
    }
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
