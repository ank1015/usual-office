// A STAND-IN for `@usual-office/sdk` (packages/sdk), which is being built beside this: the same
// exports, as the SDK's contract with the server gives them, doing a small part of the API
// (`packages/sdk/api.d.ts`): workbooks' tabs, a range's values and formulas, writing values,
// adding sheets and pages, a page's HTML (with its elements' IDs, which the SDK's leaves out) and
// comments, and `workbook.ops`. Enough for `run` and its tests.
// When the SDK is merged, its importers import '@usual-office/sdk' instead, and this file goes
// (with src/mcp/ops.ts, whose checking the SDK does).

import {
  fromA1,
  type Op,
  toA1,
  translateFormula,
  type Value,
  type Workbook,
} from '@usual-office/core';

import { checkOperation } from './ops.ts';

/** The text of api.d.ts. */
export const API = '';

export function help(topic?: string): string {
  return topic === undefined || topic === null
    ? 'help() is not written yet: the API is packages/sdk/api.d.ts.'
    : `There is no help on "${topic}" yet.`;
}

/** The run tool's description, until the SDK's guide (packages/sdk/guides/run.md) is here. */
export function guide(name: string): string {
  if (name !== 'run') throw new Error(`There is no guide "${name}".`);
  return `Runs JavaScript that works in Usual Office's workbooks (a spreadsheet app like Excel; a workbook holds sheets of cells and HTML pages), and gives back what it returns (as JSON), what it logged, and each workbook's change.

The script is the body of an async function: use await and return at its top. Its globals are workbooks, help and console; no network, no timers.

const [file] = await workbooks.list({ query: 'budget' }); // { id, name, link, changed, tabs, access }
const wb = await workbooks.open(file.id); // by ID or link; loaded whole: what follows is at once
const sheet = wb.sheet('Sheet1');
const rows = sheet.range('A1:C9').values; // [[...], ...]; formulas: .formulas
sheet.range('D2').setValues([['=B2*C2']]);
wb.addSheet('Summary');
return rows.length;

workbooks.create({ name }) makes a workbook and workbooks.duplicate(idOrLink, { name }) a copy, opened. Every change a script makes in a workbook is sent as one change when it ends, credited to you and seen live by people with the file open; a script that throws sends nothing. help() lists the API.`;
}

export interface WorkbookMeta {
  id: string;
  name: string;
  link: string;
  access: 'edit' | 'view';
}

type TabInfo = {
  id: string;
  name: string;
  kind: 'sheet' | 'page';
  index: number;
  hidden: boolean;
  color: string | null;
};

type Opened = {
  meta: WorkbookMeta;
  workbook: Workbook;
  ops: Op[];
  /** The cells showing an error when it was opened. */
  errors: Set<string>;
};

/** The SDK's client: evaluated in the script's sandbox, it defines `globalThis.__usual`. */
export const clientSource = String.raw`globalThis.__usual = {
  scriptGlobals(call) {
    const rangeOf = (wb, tab, address) => {
      const read = () => call('range.read', [wb.id, tab.id, address]);
      const write = (values) => call('range.setValues', [wb.id, tab.id, address, values]);
      return {
        get address() { return read().address; },
        get values() { return read().values; },
        set values(values) { write(values); },
        get formulas() { return read().formulas; },
        set formulas(values) { write(values); },
        get text() { return read().text; },
        setValues: write,
        toJSON() { return read().address; },
      };
    };
    const sheetOf = (wb, tab) => ({
      ...tab,
      range: (address) => rangeOf(wb, tab, address),
      get usedRange() { return rangeOf(wb, tab, call('sheet.used', [wb.id, tab.id])); },
      toJSON: () => ({ name: tab.name, kind: 'sheet' }),
    });
    const pageOf = (wb, tab) => ({
      ...tab,
      get html() { return call('page.html', [wb.id, tab.id]); },
      setHtml: (html) => call('page.setHtml', [wb.id, tab.id, html]),
      editHtml: (oldText, newText, options = {}) =>
        call('page.editHtml', [wb.id, tab.id, oldText, newText, options.all === true]),
      get comments() {
        return call('page.comments', [wb.id, tab.id]).map((thread) => ({
          ...thread,
          reply: (text) => call('thread.reply', [wb.id, thread.id, text]),
          resolve: () => call('thread.resolve', [wb.id, thread.id]),
        }));
      },
      toJSON: () => ({ name: tab.name, kind: 'page' }),
    });
    const tabOf = (wb, tab) => (tab.kind === 'sheet' ? sheetOf(wb, tab) : pageOf(wb, tab));
    const workbookOf = (meta) => {
      const id = meta.id;
      const wb = {
        ...meta,
        get tabs() { return call('workbook.tabs', [id]).map((tab) => tabOf(wb, tab)); },
        get sheets() { return wb.tabs.filter((tab) => tab.kind === 'sheet'); },
        get pages() { return wb.tabs.filter((tab) => tab.kind === 'page'); },
        tab: (name) => tabOf(wb, call('workbook.tab', [id, name, null])),
        sheet: (name) => sheetOf(wb, call('workbook.tab', [id, name, 'sheet'])),
        page: (name) => pageOf(wb, call('workbook.tab', [id, name, 'page'])),
        addSheet: (name, options = {}) =>
          sheetOf(wb, call('workbook.addSheet', [id, name, options.at ?? null])),
        addPage: (name, options = {}) =>
          pageOf(wb, call('workbook.addPage', [id, name, options.html ?? null, options.at ?? null])),
        range: (address) => {
          const at = call('workbook.range', [id, address]);
          return rangeOf(wb, at.tab, at.address);
        },
        describe: () => call('workbook.describe', [id]),
        get allowedSites() { return call('workbook.allowedSites', [id]); },
        allowSite: (site) => call('workbook.ops', [id, [{ type: 'allowDomain', domain: site }]]),
        removeSite: (site) => call('workbook.ops', [id, [{ type: 'removeDomain', domain: site }]]),
        ops: (operations) => call('workbook.ops', [id, operations]),
        toJSON: () => meta,
      };
      return wb;
    };
    return {
      workbooks: {
        list: (options = {}) => call('workbooks.list', [options]),
        open: (idOrLink) => call('workbooks.open', [idOrLink]).then(workbookOf),
        create: (options) => call('workbooks.create', [options]).then(workbookOf),
        duplicate: (idOrLink, options) =>
          call('workbooks.duplicate', [idOrLink, options]).then(workbookOf),
      },
      help: (topic) => call('help', topic === undefined ? [] : [topic]),
    };
  },
};`;

function plain(value: Value, display: string): string | number | boolean | null {
  switch (value.type) {
    case 'number':
    case 'text':
    case 'bool':
      return value.value;
    case 'empty':
      return null;
    case 'error':
      return display;
  }
}

function inputOf(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return String(value);
}

function quoted(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `'${name.replaceAll("'", "''")}'`;
}

export class ScriptHost {
  readonly #opened = new Map<string, Opened>();
  readonly #author: { id: string; name: string };
  readonly #now: () => number;
  readonly #newId: () => string;

  constructor(options: {
    mode: 'script' | 'page';
    author: { id: string; name: string };
    now: () => number;
    newId: () => string;
  }) {
    this.#author = options.author;
    this.#now = options.now;
    this.#newId = options.newId;
  }

  attach(meta: WorkbookMeta, workbook: Workbook): void {
    this.#opened.set(meta.id, { meta, workbook, ops: [], errors: new Set(errorCells(workbook)) });
  }

  ops(workbookId: string): Op[] {
    return this.#opened.get(workbookId)?.ops ?? [];
  }

  errorsAdded(
    workbookId: string,
  ): { sheet: string; cell: string; formula: string; error: string }[] {
    const opened = this.#opened.get(workbookId);
    if (opened === undefined) return [];
    const added = [];
    for (const sheet of opened.workbook.sheets()) {
      if (sheet.kind !== 'sheet') continue;
      for (const cell of opened.workbook.cells(sheet.id)) {
        if (cell.value.type !== 'error' || !cell.input.startsWith('=')) continue;
        if (opened.errors.has(`${sheet.id}!${cell.row},${cell.col}`)) continue;
        added.push({
          sheet: sheet.name,
          cell: toA1(cell.row, cell.col),
          formula: cell.input,
          error: cell.display,
        });
      }
    }
    return added;
  }

  call(method: string, args: unknown[]): unknown {
    if (method === 'help') return help(args[0] as string | undefined);
    const opened = this.#opened.get(String(args[0]));
    if (opened === undefined) throw new Error('That workbook is not open in this script.');
    const { workbook } = opened;
    const tab = (nameOrId: string, kind: 'sheet' | 'page' | null): TabInfo => {
      const tabs = tabsOf(workbook);
      const found =
        tabs.find((t) => t.id === nameOrId) ??
        tabs.find((t) => t.name.toLowerCase() === nameOrId.toLowerCase());
      if (found === undefined) {
        throw new Error(
          `There is no tab "${nameOrId}". The tabs are: ${tabs.map((t) => `"${t.name}"`).join(', ')}.`,
        );
      }
      if (kind !== null && found.kind !== kind) {
        throw new Error(`"${found.name}" is a ${found.kind}, not a ${kind}.`);
      }
      return found;
    };
    const change = (ops: Op[]) => {
      if (opened.meta.access !== 'edit') {
        throw new Error(`This agent may only view "${opened.meta.name}": it cannot change it.`);
      }
      for (const op of ops) workbook.apply(op);
      opened.ops.push(...ops);
    };
    switch (method) {
      case 'workbook.tabs':
        return tabsOf(workbook);
      case 'workbook.tab':
        return tab(String(args[1]), args[2] as 'sheet' | 'page' | null);
      case 'workbook.addSheet':
      case 'workbook.addPage': {
        const id = this.#newId();
        const name = String(args[1]);
        const ops: Op[] =
          method === 'workbook.addSheet'
            ? [{ type: 'addSheet', id, name }]
            : [
                { type: 'addTab', id, name, kind: 'html' },
                ...(typeof args[2] === 'string'
                  ? [{ type: 'setPage', sheet: id, html: args[2] } satisfies Op]
                  : []),
              ];
        const at = args[method === 'workbook.addSheet' ? 2 : 3];
        if (typeof at === 'number') ops.push({ type: 'moveSheet', sheet: id, to: at });
        change(ops);
        return tab(id, null);
      }
      case 'workbook.range': {
        const address = String(args[1]);
        const bang = address.lastIndexOf('!');
        if (bang === -1) throw new Error(`"${address}" names no sheet: write it as Sheet1!A1.`);
        const name = address
          .slice(0, bang)
          .replace(/^'(.*)'$/, '$1')
          .replaceAll("''", "'");
        return { tab: tab(name, 'sheet'), address: address.slice(bang + 1) };
      }
      case 'workbook.allowedSites':
        return workbook.allowedDomains();
      case 'workbook.describe':
        return {
          name: opened.meta.name,
          tabs: tabsOf(workbook).map((t) => ({
            name: t.name,
            kind: t.kind,
            hidden: t.hidden,
            ...(t.kind === 'sheet'
              ? { used: workbook.sheetSummary(t.id).used ?? null }
              : { size: workbook.page(t.id).html.length }),
          })),
        };
      case 'workbook.ops': {
        const given = args[1];
        if (!Array.isArray(given)) throw new Error('ops takes a list of operations.');
        const ops = given.map((value: unknown, index) => {
          const checked = checkOperation(this.#credited(value));
          if ('problem' in checked) {
            throw new Error(`Operation ${index + 1} of ${given.length}: ${checked.problem}.`);
          }
          return checked.op;
        });
        change(ops);
        return undefined;
      }
      case 'sheet.used':
        return workbook.sheetSummary(String(args[1])).used ?? 'A1';
      case 'range.read': {
        const sheet = tab(String(args[1]), 'sheet');
        const read = workbook.readRange(sheet.id, String(args[2]));
        return {
          address: `${quoted(sheet.name)}!${read.address}`,
          values: read.rows.map((row) => row.map((cell) => plain(cell.value, cell.display))),
          formulas: read.rows.map((row) =>
            row.map((cell) =>
              cell.input?.startsWith('=') === true ? cell.input : plain(cell.value, cell.display),
            ),
          ),
          text: read.rows.map((row) => row.map((cell) => cell.display)),
        };
      }
      case 'range.setValues': {
        const sheet = tab(String(args[1]), 'sheet');
        const address = String(args[2]);
        const values = args[3];
        const [first = address, last] = address.split(':');
        const start = fromA1(first);
        const ops: Op[] = [];
        if (Array.isArray(values)) {
          (values as unknown[][]).forEach((row, r) =>
            row.forEach((value, c) =>
              ops.push({
                type: 'setCell',
                sheet: sheet.id,
                row: start.row + r,
                col: start.col + c,
                input: inputOf(value),
              }),
            ),
          );
        } else {
          const end = last === undefined ? start : fromA1(last);
          const input = inputOf(values);
          for (let r = start.row; r <= end.row; r++) {
            for (let c = start.col; c <= end.col; c++) {
              ops.push({
                type: 'setCell',
                sheet: sheet.id,
                row: r,
                col: c,
                input: input.startsWith('=')
                  ? translateFormula(input, r - start.row, c - start.col)
                  : input,
              });
            }
          }
        }
        change(ops);
        return undefined;
      }
      case 'page.html':
        return workbook.page(tab(String(args[1]), 'page').id).html;
      case 'page.setHtml':
        change([
          { type: 'setPage', sheet: tab(String(args[1]), 'page').id, html: String(args[2]) },
        ]);
        return { sites: [] };
      case 'page.editHtml': {
        const page = tab(String(args[1]), 'page');
        const html = workbook.page(page.id).html;
        const [oldText, newText] = [String(args[2]), String(args[3])];
        const count = html.split(oldText).length - 1;
        if (count === 0) throw new Error('That text is not in the page.');
        if (count > 1 && args[4] !== true) {
          throw new Error(
            `That text is in the page ${count} times: give more of it, or { all: true }.`,
          );
        }
        change([{ type: 'setPage', sheet: page.id, html: html.replaceAll(oldText, newText) }]);
        return { sites: [] };
      }
      case 'page.comments':
        return workbook.comments(tab(String(args[1]), 'page').id).map((thread) => ({
          id: thread.id,
          at: thread.element ?? '',
          resolved: thread.resolved,
          messages: thread.messages.map((message) => ({
            author: message.author,
            text: message.text,
            time: new Date(message.at).toISOString(),
          })),
        }));
      case 'thread.reply':
        change([
          {
            type: 'replyComment',
            thread: String(args[1]),
            id: this.#newId(),
            author: this.#author.name,
            text: String(args[2]),
            at: this.#now(),
          },
        ]);
        return undefined;
      case 'thread.resolve':
        change([{ type: 'resolveThread', thread: String(args[1]), resolved: true }]);
        return undefined;
      default:
        throw new Error(`The API has no "${method}" (yet).`);
    }
  }

  /** A comment the agent writes is its own, written now, whatever it gave. */
  #credited(given: unknown): unknown {
    if (typeof given !== 'object' || given === null) return given;
    const op = given as Record<string, unknown>;
    if (op['type'] !== 'addComment' && op['type'] !== 'replyComment') return given;
    return { ...op, author: this.#author.name, at: this.#now() };
  }
}

function tabsOf(workbook: Workbook): TabInfo[] {
  return workbook.sheets().map((sheet, index) => ({
    id: sheet.id,
    name: sheet.name,
    kind: sheet.kind === 'sheet' ? 'sheet' : 'page',
    index,
    hidden: sheet.hidden,
    color: sheet.color,
  }));
}

function errorCells(workbook: Workbook): string[] {
  const cells: string[] = [];
  for (const sheet of workbook.sheets()) {
    if (sheet.kind !== 'sheet') continue;
    for (const cell of workbook.cells(sheet.id)) {
      if (cell.value.type === 'error') cells.push(`${sheet.id}!${cell.row},${cell.col}`);
    }
  }
  return cells;
}
