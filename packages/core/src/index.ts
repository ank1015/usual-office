// The engine, for TypeScript: usual-core's wasm build, loaded once, with its errors turned into
// `CoreError`s that say their code. Every type here is generated from the Rust types, so this
// file only loads the module and wraps its calls.

import init, {
  changeDecimals as wasmChangeDecimals,
  fileVersion,
  formatNumber as wasmFormatNumber,
  fromA1 as wasmFromA1,
  functionCatalog as wasmFunctionCatalog,
  initSync,
  isValidNumberFormat as wasmIsValidNumberFormat,
  numberFormatPattern as wasmNumberFormatPattern,
  toA1 as wasmToA1,
  translateFormula as wasmTranslateFormula,
  Workbook as WasmWorkbook,
} from '../wasm/usual_wasm.js';
import type {
  BorderLines,
  CellFormat,
  CellRef,
  CellView,
  Clock,
  FormattedCell,
  FunctionInfo,
  NumberFormat,
  Op,
  Range,
  SheetInfo,
  SheetLayout,
  Shown,
  Value,
} from '../wasm/usual_wasm.js';

export type {
  Border,
  BorderEdge,
  BorderLines,
  BorderPatch,
  BorderStyle,
  CellFormat,
  CellRef,
  CellView,
  Change,
  Clock,
  ColumnLayout,
  DeleteShift,
  FormattedCell,
  FormatPatch,
  FunctionCategory,
  FunctionInfo,
  HorizontalAlign,
  InsertShift,
  MergeHow,
  NumberFormat,
  NumberFormatKind,
  Op,
  Range,
  Rotation,
  RowLayout,
  SheetInfo,
  SheetLayout,
  Shown,
  StackedRotation,
  Value,
  VerticalAlign,
  Wrap,
} from '../wasm/usual_wasm.js';

let loading: Promise<void> | undefined;

/**
 * Loads the engine, in a browser: from the `.wasm` file beside this module, once. Everything
 * else here needs it to have finished.
 */
export function loadCore(): Promise<void> {
  loading ??= init().then(() => undefined);
  return loading;
}

/** Loads the engine from its bytes, at once: for Node, where there is nothing to fetch. */
export function loadCoreSync(wasm: BufferSource): void {
  initSync({ module: wasm });
  loading = Promise.resolve();
}

/**
 * Why the engine refused something. `code` is the kind, which stays the same between
 * versions (such as `unknown_sheet`); the message is for people.
 */
export class CoreError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'CoreError';
    this.code = code;
  }
}

/** The engine's errors, which start with their code in brackets, as `CoreError`s. */
function call<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const match = /^\[([a-z_]+)\] (.*)$/s.exec(message);
    if (match?.[1] !== undefined && match[2] !== undefined) {
      throw new CoreError(match[1], match[2]);
    }
    throw new CoreError('unknown', message);
  }
}

/**
 * A workbook. It is changed only by `apply`: what a person does in the app and what an agent
 * does through code are the same operations. Free it with `free()`, or `using`.
 */
export class Workbook implements Disposable {
  #inner: WasmWorkbook;

  private constructor(inner: WasmWorkbook) {
    this.#inner = inner;
  }

  /** A new workbook, with one empty sheet. */
  static create(): Workbook {
    return new Workbook(new WasmWorkbook()).#clocked();
  }

  /** The workbook a file holds, of this version or an earlier one. */
  static fromJson(json: string): Workbook {
    return new Workbook(call(() => WasmWorkbook.fromJson(json))).#clocked();
  }

  /**
   * Applies an operation. Refused, it throws a `CoreError` and changes nothing. The engine has
   * no clock: the operation is applied at the time now, so that what it works out sees a current
   * `TODAY()` and `NOW()`, and `RAND()` changes with each edit, as in Sheets.
   */
  apply(op: Op): void {
    call(() => this.#inner.applyAt(op, clockNow()));
  }

  /**
   * Sets the date and time `TODAY`, `NOW` and the random functions see, and works out again
   * the formulas that use them. `apply` sets it to the time now by itself.
   */
  setClock(clock: Clock): void {
    call(() => this.#inner.setClock(clock));
  }

  #clocked(): this {
    this.setClock(clockNow());
    return this;
  }

  /** The sheets, in order. */
  sheets(): SheetInfo[] {
    return call(() => this.#inner.sheets());
  }

  /** The cells of a sheet that have an input, in row and then column order. */
  cells(sheet: string): CellView[] {
    return call(() => this.#inner.cells(sheet));
  }

  /** One cell's set format attributes, or an empty object. */
  format(sheet: string, row: number, col: number): CellFormat {
    return call(() => this.#inner.format(sheet, { row, col }));
  }

  /** The formatted cells, in row and then column order. */
  formats(sheet: string): FormattedCell[] {
    return call(() => this.#inner.formats(sheet));
  }

  /** The marked border lines, horizontal and vertical. */
  borders(sheet: string): BorderLines {
    return call(() => this.#inner.borders(sheet));
  }

  /** The merged ranges, in top-left cell order. */
  merges(sheet: string): Range[] {
    return call(() => this.#inner.merges(sheet));
  }

  /** The sheet size, row and column overrides, and frozen counts. */
  layout(sheet: string): SheetLayout {
    return call(() => this.#inner.layout(sheet));
  }

  /** The workbook's file, at the current version. */
  toJson(): string {
    return this.#inner.toJson();
  }

  free(): void {
    this.#inner.free();
  }

  [Symbol.dispose](): void {
    this.free();
  }
}

/** A cell's address as people write it, such as `B3`. */
export function toA1(row: number, col: number): string {
  return call(() => wasmToA1(row, col));
}

/** The cell an address such as `B3` names. */
export function fromA1(address: string): CellRef {
  return call(() => wasmFromA1(address));
}

/** The time now, as the engine's clock takes it: local time is UTC plus the offset. */
function clockNow(): Clock {
  const date = new Date();
  return { unixMs: date.getTime(), utcOffsetMinutes: -date.getTimezoneOffset() };
}

/**
 * Every function formulas can call, by category, with its syntax (`SUM(value1, [value2, …])`)
 * and a one-sentence description, as Sheets' help gives them.
 */
export function functionCatalog(): FunctionInfo[] {
  return wasmFunctionCatalog();
}

/**
 * A cell's input as it is when copied `rows` down and `cols` right (negative: up, left): a
 * formula's relative references move by as much, its `$` parts stay, and a reference moved off
 * the sheet becomes `#REF!`. Any other input comes back as it is. The offsets are whole numbers.
 */
export function translateFormula(input: string, rows: number, cols: number): string {
  return wasmTranslateFormula(input, rows, cols);
}

/** A number as a number format shows it (the automatic format without one). */
export function formatNumber(value: number, format?: NumberFormat): Shown {
  return call(() => wasmFormatNumber(value, format ?? null));
}

/** The pattern a number format shows by: its own, or its kind's; `undefined` for automatic. */
export function numberFormatPattern(format: NumberFormat): string | undefined {
  return call(() => wasmNumberFormatPattern(format));
}

/** Whether a custom number format pattern can be read. */
export function isValidNumberFormat(pattern: string): boolean {
  return wasmIsValidNumberFormat(pattern);
}

/**
 * The number format after Increase (`more`) or Decrease decimal places, for a cell with this
 * format and value, as Sheets changes it; `undefined` when nothing changes.
 */
export function changeDecimals(
  format: NumberFormat | undefined,
  value: Value | undefined,
  more: boolean,
): NumberFormat | undefined {
  return call(() => wasmChangeDecimals(format, value, more));
}

/** The version of the workbook file this build writes. */
export function workbookFileVersion(): number {
  return fileVersion();
}
