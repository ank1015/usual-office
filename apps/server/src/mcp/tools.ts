// The MCP tools: what an agent can do with workbooks. Reads go through the engine's queries
// (`readRange`, `sheetSummary`, the sheet's cells); every change is operations in one envelope,
// credited to the agent for its person (src/mcp/actor.ts), submitted through `WorkbookAccess`:
// placed in the workbook's order, or refused with the engine's reason.
//
// Rows and columns are as the engine numbers them, from 0, in operations; addresses (`B3`,
// `A1:D20`) are as people write them. Tools that take addresses turn them into operations.
//
// Each tool that reads cells says where (`OpenWorkbook.readAt`), before it answers, for those with
// the file open to see the agent's cursor there; a change shows it where it wrote, once placed.

import { McpServer } from '@modelcontextprotocol/server';
import {
  type CellFormat,
  type CellRead,
  engineVersion,
  type Envelope,
  fromA1,
  type Op,
  type Range,
  type SheetInfo,
  toA1,
  type Value,
  type Workbook,
} from '@usual-office/core';
import { z } from 'zod';

import { type Actor, authorOf, deviceOf, nextCount } from './actor.ts';
import type { OpenWorkbook, WorkbookAccess } from './access.ts';
import { checkOperation, OPERATION_TYPES, operationSchema } from './ops.ts';
import { Refusal } from './refusal.ts';
import { RENDER_PAGE, renderPage } from './render.ts';
import { RoomsUnavailable } from './room.ts';
import type { Renderer } from '../render/browser.ts';
import { MAX_PRESENCE_RANGES } from '../rooms/presence.ts';

/** The most cells one read gives, and one set_values writes. */
export const MAX_CELLS = 20_000;
/** The most operations in one change. */
export const MAX_OPERATIONS = 5_000;

type Result = { content: { type: 'text'; text: string }[]; isError?: boolean };

/** A tool's answer: JSON, which an agent reads as well as a person does. */
function answer(value: unknown): Result {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

function refused(message: string): Result {
  return { content: [{ type: 'text', text: message }], isError: true };
}

/** Runs a tool, its refusals (and the engine's) answered as tool errors that say why. */
function tool<A>(run: (args: A) => Promise<unknown>): (args: A) => Promise<Result> {
  return guarded(async (args) => answer(await run(args)));
}

/** As `tool`, for one that gives its answer as MCP content itself (render_page's picture). */
function guarded<A, R>(run: (args: A) => Promise<R>): (args: A) => Promise<R | Result> {
  return async (args) => {
    try {
      return await run(args);
    } catch (error) {
      if (error instanceof Refusal || error instanceof RoomsUnavailable)
        return refused(error.message);
      if (error instanceof Error && error.name === 'CoreError') {
        return refused(`${error.message} [${(error as Error & { code: string }).code}]`);
      }
      throw error;
    }
  };
}

const fileArg = z.string().describe("The file's ID, from list_files.");
const sheetArg = z
  .string()
  .optional()
  .describe('The sheet, by its name or ID. Without it, the first visible sheet.');

/** The tab named (by ID, or name without case), if there is one. */
function tabNamed(workbook: Workbook, name: string): SheetInfo | undefined {
  const tabs = workbook.sheets();
  return (
    tabs.find((s) => s.id === name) ?? tabs.find((s) => s.name.toLowerCase() === name.toLowerCase())
  );
}

/**
 * The sheet named (by ID, or name without case), or the first visible one: a grid of cells,
 * as the tools for cells want. A tab of another kind has none (decision 0020).
 */
function sheetOf(workbook: Workbook, sheet: string | undefined): SheetInfo {
  const sheets = workbook.sheets().filter((s) => s.kind === 'sheet');
  if (sheet === undefined) {
    const first = sheets.find((s) => !s.hidden) ?? sheets[0];
    if (first === undefined) throw new Refusal('The workbook has no sheets.');
    return first;
  }
  const found = tabNamed(workbook, sheet);
  if (found !== undefined && found.kind !== 'sheet') {
    throw new Refusal(
      `"${found.name}" is an HTML page, not a sheet: it has no cells. Read and change it with read_page and write_page.`,
    );
  }
  if (found === undefined) {
    throw new Refusal(
      `There is no sheet "${sheet}". The sheets are: ${sheets.map((s) => `"${s.name}"`).join(', ')}.`,
    );
  }
  return found;
}

/** The page named (by ID, or name without case). */
function pageOf(workbook: Workbook, page: string): SheetInfo {
  const found = tabNamed(workbook, page);
  if (found === undefined) {
    const pages = workbook.sheets().filter((s) => s.kind === 'html');
    throw new Refusal(
      pages.length === 0
        ? `There is no page "${page}", nor any page: write_page makes one.`
        : `There is no page "${page}". The pages are: ${pages.map((s) => `"${s.name}"`).join(', ')}.`,
    );
  }
  if (found.kind !== 'html') {
    throw new Refusal(`"${found.name}" is a sheet, not an HTML page: read it with read_range.`);
  }
  return found;
}

/** `Sheet 1!A1:B2` or `'My sheet'!A1`: the sheet named in an address, and the rest. */
function splitAddress(
  address: string,
  sheet: string | undefined,
): { sheet?: string; address: string } {
  const at = address.lastIndexOf('!');
  if (at === -1) return sheet === undefined ? { address } : { sheet, address };
  const named = address
    .slice(0, at)
    .replace(/^'(.*)'$/, '$1')
    .replaceAll("''", "'");
  return { sheet: named, address: address.slice(at + 1) };
}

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

const INCLUDE = ['values', 'formulas', 'formats', 'text'] as const;
type Include = (typeof INCLUDE)[number];

function grids(rows: CellRead[][], include: readonly Include[]) {
  const out: Partial<Record<Include, unknown[][]>> = {};
  const map = <T>(f: (cell: CellRead) => T) => rows.map((row) => row.map(f));
  if (include.includes('values')) out.values = map((cell) => plain(cell.value, cell.display));
  if (include.includes('formulas')) {
    out.formulas = map((cell) => (cell.input?.startsWith('=') === true ? cell.input : null));
  }
  if (include.includes('formats')) {
    out.formats = map((cell): CellFormat | null => cell.format ?? null);
  }
  if (include.includes('text')) out.text = map((cell) => cell.display);
  return out;
}

/** Where an agent's changes go in: one envelope, at the time now, in UTC. */
async function change(
  db: D1Database,
  actor: Actor,
  workbook: OpenWorkbook,
  ops: Op[],
): Promise<{ applied: number; version: number }> {
  if (workbook.file.role !== 'edit') {
    throw new Refusal(`This agent may only view "${workbook.file.name}": it cannot change it.`);
  }
  if (ops.length === 0) return { applied: 0, version: -1 };
  const envelope: Envelope = {
    id: crypto.randomUUID(),
    device: deviceOf(actor),
    count: await nextCount(db, actor),
    // An agent has no time zone of its own: TODAY() and NOW() see UTC.
    time: { unixMs: Date.now(), utcOffsetMinutes: 0 },
    author: authorOf(actor),
    engine: engineVersion(),
    ops,
  };
  const submitted = await workbook.submit(envelope);
  if (!submitted.placed) {
    throw new Refusal(
      `The change was refused, and nothing was changed: ${submitted.message} [${submitted.code}]`,
    );
  }
  return { applied: ops.length, version: submitted.seq };
}

/**
 * A comment an agent writes is its own, written now: its author and time are the agent's and the
 * server's, whatever it gave.
 */
function credited(given: Record<string, unknown>, actor: Actor): Record<string, unknown> {
  if (given['type'] !== 'addComment' && given['type'] !== 'replyComment') return given;
  const author = [...authorOf(actor).name].slice(0, 256).join('');
  return { ...given, author, at: Date.now() };
}

/** The operations that edit one element of a page (decision 0022). */
const ELEMENT_EDITS = new Set<Op['type']>([
  'setElementStyle',
  'setElementText',
  'setElementContent',
  'setElementAttribute',
  'setElementTag',
  'insertElement',
  'removeElement',
  'moveElement',
  'setPageStyle',
]);

/** The top-left cell, as a range: where an agent reading a page is shown, as it has no cells. */
const ORIGIN: Range = { startRow: 0, startCol: 0, endRow: 0, endCol: 0 };

/** `Sheet1!B2:C9`, with the sheet's name quoted when it must be. */
function addressOf(sheet: string, range: Range): string {
  const name = /^[A-Za-z_][A-Za-z0-9_.]*$/.test(sheet) ? sheet : `'${sheet.replaceAll("'", "''")}'`;
  const first = toA1(range.startRow, range.startCol);
  const last = toA1(range.endRow, range.endCol);
  return `${name}!${first === last ? first : `${first}:${last}`}`;
}

const PAGE_DESCRIPTION = `Writes an HTML page of the workbook, a tab of its own beside its sheets, making it when no tab has its name. People with the file open see it live, rendered across the whole page; it is one change, credited to you, and can be undone.

The page runs in a sandboxed frame that reaches only the sites the workbook allows (read_page gives them as allowedDomains; none at first): over https, it may load scripts, styles, fonts, images, media and frames from them, and fetch from them. Anything else must be inline (<style>, <script>, images as data: URLs). To use a library from a CDN or data from an API, allow its site first, with apply_operations: allowDomain {domain: "cdn.jsdelivr.net"} (a host name, or "*.example.com" for its subdomains; not localhost, local names or IP addresses; at most 64), and removeDomain {domain} when no page needs it. People see which sites a page reaches. A site the page fetches from must allow any origin (Access-Control-Allow-Origin: *); requests carry no cookies. Put content in the markup and use script for behaviour, so that people can still edit it.

It reads the workbook's sheets, never cells of its own:
- data-bind: an element with data-bind="name" (or an address, data-bind="Sheet1!B2") shows what the binding's cells show (their formatted text), kept up to date: one cell's text; a <table>'s rows, one cell each; a <ul> or <ol>'s items; anything else, the cells' text joined by ", ".
- window.usual, in scripts: usual.getBinding(name), usual.getRange("Sheet1!A1:C9") and usual.getCell("Sheet1!B2") give promises of the cells (rows of { address, input, display, value }; value is {type, value}); usual.onChange(fn) calls fn({ version, bindings }) now and each time what the page reads changes, bindings by name. An address always names its sheet.
- Changing cells: usual.setCell("Sheet1!B2", "42"), usual.setCells([{ address: "Sheet1!A1", input: "x" }, …]) (at most 500) and usual.clearRange("Sheet1!A1:C9") change a sheet's cells as if typed there, and give a promise kept once made. They work only while the person viewing the page has just clicked or typed in it (call them from a click or change handler): calls as the page loads, from timers, or in Edit mode are refused, as are those of people who may only view the file, and more than 20 a second. Each is one change, credited to that person and undone as one. An <input>, <select> or <textarea> with data-bind naming one cell (a binding of one cell, or an address) shows the cell's input and sets it when the person changes it (a checkbox sets TRUE or FALSE).
- Bindings one at a time, with apply_operations: setPageBinding {sheet, name, source: {sheet, range}} adds or changes one; source: null takes it out.

A binding follows its cells when rows and columns are inserted or deleted, and when its sheet is renamed; an address in a script does not. Prefer bindings.

Every element shown has an ID, data-uid="…", which the page gives the elements you write without one. People edit the page as it is shown, element by element, by these IDs: when you write a page again, keep the data-uid of each element you keep, and give write_page the version read_page gave you: edits people made since you read it are then made in what you write too. To change one element and nothing else, use apply_operations: setElementStyle {sheet, element, styles: {"color": "#0f7c41", "font-size": null}}, setElementText {sheet, element, text}, setElementContent {sheet, element, html}, setElementAttribute {sheet, element, name, value}, insertElement {sheet, id (new), parent?, before?, html (one element)}, removeElement {sheet, element}, moveElement {sheet, element, parent?, before?}, setPageStyle {sheet, styles}; "sheet" is the page's name or ID, "element" the data-uid.

People comment on a page's elements; read_page gives the threads (comments), each with the element it is on (its data-uid; a thread stays when its element is taken out). Reply, resolve and start threads with apply_operations: replyComment {thread, id (new), text}, resolveThread {thread, resolved: true}, addComment {sheet, row: 0, col: 0, element, id (new), text}. Their author and time are set for you.`;

/** A range of an address the engine gave (`A1:D20`, `B2`). */
function rangeOfAddress(address: string): Range {
  const [first = address, last = first] = address.split(':');
  const a = fromA1(first);
  const b = fromA1(last);
  return {
    startRow: Math.min(a.row, b.row),
    startCol: Math.min(a.col, b.col),
    endRow: Math.max(a.row, b.row),
    endCol: Math.max(a.col, b.col),
  };
}

const APPLY_DESCRIPTION = `Changes a workbook. The operations are applied in order as one change, all or none: it is credited to you (for the person you act for), seen live by anyone with the file open, and can be undone. If one is refused, nothing changes and the error says why.

Each operation is a JSON object with a "type" and its fields. Rows and columns count from 0 (A1 is row 0, col 0; B3 is row 2, col 1). "sheet" is the sheet's name or ID (list_sheets). A range is {"startRow":0,"startCol":0,"endRow":9,"endCol":3}, both ends included. IDs you give to new things (sheets, tables, charts) must be new: use a UUID.

Common operations:
- {"type":"setCell","sheet":"Sheet1","row":0,"col":1,"input":"=SUM(A1:A9)"}: the input as a person types it ("42", "Total", "=A1*2"); "" empties the cell.
- {"type":"clearCells","sheet":"Sheet1","ranges":[RANGE]}: empties inputs, keeps formats.
- {"type":"setFormat","sheet":"Sheet1","range":RANGE,"format":{"bold":true,"fillColor":"#fff2cc","horizontalAlign":"center","numberFormat":{"kind":"currency"}}}: null unsets an attribute. Number format kinds: automatic, number, percent, scientific, accounting, financial, currency, currencyRounded, date, time, dateTime, duration, text, custom (with "pattern", e.g. "0.0%").
- {"type":"insertRows","sheet":"Sheet1","at":2,"count":3}: before row 2. {"type":"deleteRows","sheet":"Sheet1","start":2,"end":4}: rows 2 to 4. insertColumns and deleteColumns are the same for columns.
- {"type":"addSheet","id":"<uuid>","name":"Summary"}, {"type":"renameSheet","sheet":"Sheet1","name":"Data"}, {"type":"removeSheet","sheet":"Old"}.
- {"type":"merge","sheet":"Sheet1","range":RANGE,"how":"all"}, {"type":"setColumnWidth","sheet":"Sheet1","start":0,"end":0,"width":160} (pixels), {"type":"freeze","sheet":"Sheet1","rows":1,"columns":0}.
- {"type":"sortRange","sheet":"Sheet1","range":RANGE,"keys":[{"column":2,"ascending":false}],"hasHeader":true}: "column" is the sheet's column.
- {"type":"addTable","sheet":"Sheet1","id":"<uuid>","range":RANGE,"name":"Sales","hasHeader":true}.

Every type: ${OPERATION_TYPES.join(', ')}. operation_schema gives the JSON Schema of any of them.`;

/** The tools, for an agent acting as `actor`. */
export function mcpServer(
  db: D1Database,
  access: WorkbookAccess,
  actor: Actor,
  render: { origin: string; renderer: Renderer | undefined } = {
    origin: '',
    renderer: undefined,
  },
): McpServer {
  const server = new McpServer(
    { name: 'usual-office', title: 'Usual Office', version: '1.0.0' },
    {
      instructions:
        'Workbooks in Usual Office, a spreadsheet app like Excel. A workbook holds tabs: sheets of cells, and HTML pages that show what its sheets hold (list_sheets gives each tab and its kind). list_files gives the files you may open; read sheets with read_range, sheet_summary and find; change them with set_values, insert_rows, delete_rows or apply_operations; read and write pages with read_page and write_page, and see them as people do with render_page. Your changes are shown live to people who have the file open, credited to you for the person you act for.',
    },
  );

  async function open(file: string): Promise<OpenWorkbook> {
    const workbook = await access.open(actor, file);
    if (workbook === undefined) {
      throw new Refusal(
        `There is no file "${file}" that this agent may open. list_files gives them.`,
      );
    }
    return workbook;
  }

  /** A tool whose arguments are its schema's. */
  function register<S extends z.ZodObject>(
    name: string,
    config: {
      title: string;
      description: string;
      inputSchema: S;
      annotations: { readOnlyHint: boolean; destructiveHint?: boolean; openWorldHint: boolean };
    },
    run: (args: z.infer<S>) => Promise<unknown>,
  ) {
    server.registerTool(name, config, tool(run) as never);
  }

  const readOnly = { readOnlyHint: true, openWorldHint: false } as const;
  const changes = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

  register(
    'list_files',
    {
      title: 'List files',
      description:
        'The workbooks this agent may open: each one\'s ID, name, owner, whether you may "edit" or only "view" it, and when it last changed.',
      inputSchema: z.object({}),
      annotations: readOnly,
    },
    async () => {
      const files = await access.list(actor);
      return {
        files: files.map((file) => ({
          ...file,
          updatedAt: new Date(file.updatedAt).toISOString(),
        })),
      };
    },
  );

  register(
    'create_file',
    {
      title: 'Create a workbook',
      description:
        'Makes a new, empty workbook (one sheet, "Sheet1") owned by the person you act for, and gives its ID.',
      inputSchema: z.object({
        name: z.string().trim().min(1).max(255).describe('Its name, as the app lists it.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ name }) => {
      if (actor.kind === 'link') {
        throw new Refusal('This agent has a link to one file: it cannot make new files.');
      }
      const file = await access.create(actor, name);
      return { file: { ...file, updatedAt: new Date(file.updatedAt).toISOString() } };
    },
  );

  register(
    'list_sheets',
    {
      title: 'List sheets',
      description:
        'A workbook\'s tabs, in order: each one\'s ID, name, kind, whether it is hidden, and its used range. The kind is "sheet" for a grid of cells, "html" for an HTML page, which has no cells (read_page).',
      inputSchema: z.object({ file: fileArg }),
      annotations: readOnly,
    },
    async ({ file }) => {
      const workbook = await open(file);
      return workbook.read((book) => ({
        sheets: book.sheets().map((sheet) => {
          const used = book.sheetSummary(sheet.id).used;
          return {
            id: sheet.id,
            name: sheet.name,
            kind: sheet.kind,
            hidden: sheet.hidden,
            ...(used === undefined ? {} : { used }),
          };
        }),
      }));
    },
  );

  register(
    'read_range',
    {
      title: 'Read a range',
      description: `A range's cells, row by row: "values" (numbers, text, true/false; null when empty; an error as its text, like "#DIV/0!"), "formulas" (a formula as written, null for a cell with none), "formats" (bold, colors, number format…; null for none) and "text" (what the cell shows, by its number format). Whole columns or rows (A:C, 2:5) are read to the sheet's used end. At most ${MAX_CELLS.toLocaleString('en')} cells at a time.`,
      inputSchema: z.object({
        file: fileArg,
        range: z
          .string()
          .min(1)
          .describe('An address, as A1:D20, B3, A:C or 2:5; may name its sheet, as Sheet2!A1:B4.'),
        sheet: sheetArg,
        include: z
          .array(z.enum(INCLUDE))
          .optional()
          .describe('What to give for each cell. Without it: values and formulas.'),
      }),
      annotations: readOnly,
    },
    async (args) => {
      const workbook = await open(args.file);
      const { sheet, address } = splitAddress(args.range.trim(), args.sheet);
      const { found, at } = await workbook.read((book) => {
        const info = sheetOf(book, sheet);
        const read = book.readRange(info.id, address);
        const cells = read.rows.length * (read.rows[0]?.length ?? 0);
        if (cells > MAX_CELLS) {
          throw new Refusal(
            `${read.address} is ${cells.toLocaleString('en')} cells: read at most ${MAX_CELLS.toLocaleString('en')} at a time, in smaller ranges.`,
          );
        }
        return {
          found: {
            sheet: info.name,
            range: read.address,
            ...grids(read.rows, args.include ?? ['values', 'formulas']),
          },
          at: { sheet: info.id, range: read.range },
        };
      });
      await workbook.readAt(at.sheet, [at.range]);
      return found;
    },
  );

  register(
    'sheet_summary',
    {
      title: 'Summarize a sheet',
      description:
        "What a sheet holds, in short: its used range, how many cells and formulas, frozen rows and columns, merges, tables, charts, pivots and other objects. Without a sheet, every sheet's.",
      inputSchema: z.object({ file: fileArg, sheet: sheetArg }),
      annotations: readOnly,
    },
    async ({ file, sheet }) => {
      const workbook = await open(file);
      const { summary, at } = await workbook.read((book) => {
        // Its cursor goes to the sheet's used range: the sheet asked for, or the first visible.
        const shown = sheetOf(book, sheet).id;
        const used = book.sheetSummary(shown).used;
        return {
          summary:
            sheet === undefined
              ? {
                  sheets: book
                    .sheets()
                    .filter((s) => s.kind === 'sheet')
                    .map((s) => book.sheetSummary(s.id)),
                }
              : book.sheetSummary(shown),
          at: {
            sheet: shown,
            range:
              used === undefined
                ? { startRow: 0, startCol: 0, endRow: 0, endCol: 0 }
                : rangeOfAddress(used),
          },
        };
      });
      await workbook.readAt(at.sheet, [at.range]);
      return summary;
    },
  );

  register(
    'find',
    {
      title: 'Find',
      description:
        'Finds cells whose shown value (or, with look_in "formulas", whose input) contains the text, as Excel\'s Find: in one sheet or every sheet. Gives each one\'s sheet, address, value and formula.',
      inputSchema: z.object({
        file: fileArg,
        text: z.string().min(1).describe('What to look for.'),
        sheet: sheetArg.describe('Only this sheet, by its name or ID. Without it, every sheet.'),
        look_in: z.enum(['values', 'formulas']).optional().describe('Without it: values.'),
        match_case: z.boolean().optional(),
        whole_cell: z
          .boolean()
          .optional()
          .describe('Only cells that are the text and nothing more.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(1000)
          .optional()
          .describe('At most this many (100 without it).'),
      }),
      annotations: readOnly,
    },
    async (args) => {
      const workbook = await open(args.file);
      const limit = args.limit ?? 100;
      const fold = (text: string) => (args.match_case === true ? text : text.toLowerCase());
      const wanted = fold(args.text);
      const { found, at } = await workbook.read((book) => {
        const sheets =
          args.sheet === undefined
            ? book.sheets().filter((s) => s.kind === 'sheet')
            : [sheetOf(book, args.sheet)];
        const matches: { sheet: string; cell: string; value: string; formula?: string }[] = [];
        // Its cursor: the cells found on the first sheet with any.
        let where: { sheet: string; ranges: Range[] } | undefined;
        const look = () => {
          for (const sheet of sheets) {
            for (const cell of book.cells(sheet.id)) {
              const text = fold(args.look_in === 'formulas' ? cell.input : cell.display);
              if (args.whole_cell === true ? text !== wanted : !text.includes(wanted)) continue;
              if (matches.length === limit) return { matches, more: true };
              matches.push({
                sheet: sheet.name,
                cell: toA1(cell.row, cell.col),
                value: cell.display,
                ...(cell.input.startsWith('=') ? { formula: cell.input } : {}),
              });
              where ??= { sheet: sheet.id, ranges: [] };
              if (where.sheet === sheet.id && where.ranges.length < MAX_PRESENCE_RANGES) {
                where.ranges.push({
                  startRow: cell.row,
                  startCol: cell.col,
                  endRow: cell.row,
                  endCol: cell.col,
                });
              }
            }
          }
          return { matches, more: false };
        };
        return { found: look(), at: where };
      });
      if (at !== undefined) await workbook.readAt(at.sheet, at.ranges);
      return found;
    },
  );

  register(
    'set_values',
    {
      title: 'Set values',
      description: `Types a block of inputs into a sheet, from its top-left cell, row by row, as a person types them: text, numbers, true/false, or formulas ("=SUM(A2:A9)"). "" empties a cell; null leaves it as it is. One change, all or none. At most ${MAX_CELLS.toLocaleString('en')} cells.`,
      inputSchema: z.object({
        file: fileArg,
        sheet: sheetArg,
        anchor: z
          .string()
          .min(1)
          .describe('The top-left cell, as B2; may name its sheet, as Sheet2!B2.'),
        values: z
          .array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])))
          .min(1)
          .describe('Rows of inputs.'),
      }),
      annotations: changes,
    },
    async (args) => {
      const cells = args.values.reduce((sum, row) => sum + row.length, 0);
      if (cells > MAX_CELLS) {
        throw new Refusal(
          `That is ${cells.toLocaleString('en')} cells: set at most ${MAX_CELLS.toLocaleString('en')} at a time.`,
        );
      }
      const workbook = await open(args.file);
      const { sheet, address } = splitAddress(args.anchor.trim(), args.sheet);
      const { id, at } = await workbook.read((book) => ({
        id: sheetOf(book, sheet).id,
        at: anchorOf(address),
      }));
      const ops: Op[] = [];
      args.values.forEach((row, r) =>
        row.forEach((value, c) => {
          if (value === null) return;
          const input = typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : String(value);
          ops.push({ type: 'setCell', sheet: id, row: at.row + r, col: at.col + c, input });
        }),
      );
      return change(db, actor, workbook, ops);
    },
  );

  register(
    'insert_rows',
    {
      title: 'Insert rows',
      description:
        "Inserts empty rows before a row, as Excel's Insert Sheet Rows: everything below moves down, and formulas follow.",
      inputSchema: z.object({
        file: fileArg,
        sheet: sheetArg,
        before: z
          .number()
          .int()
          .min(1)
          .describe('The row number (1 is the first row) the new rows go above.'),
        count: z.number().int().min(1).max(100_000).optional().describe('How many (1 without it).'),
      }),
      annotations: changes,
    },
    async (args) => {
      const workbook = await open(args.file);
      const id = await workbook.read((book) => sheetOf(book, args.sheet).id);
      return change(db, actor, workbook, [
        { type: 'insertRows', sheet: id, at: args.before - 1, count: args.count ?? 1 },
      ]);
    },
  );

  register(
    'delete_rows',
    {
      title: 'Delete rows',
      description:
        "Deletes rows with all they hold, as Excel's Delete Sheet Rows: the rows below move up, and a reference to a deleted cell becomes #REF!.",
      inputSchema: z.object({
        file: fileArg,
        sheet: sheetArg,
        from: z
          .number()
          .int()
          .min(1)
          .describe('The first row number to delete (1 is the first row).'),
        to: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe('The last row number to delete (from, without it).'),
      }),
      annotations: changes,
    },
    async (args) => {
      const to = args.to ?? args.from;
      if (to < args.from) throw new Refusal('"to" is before "from".');
      const workbook = await open(args.file);
      const id = await workbook.read((book) => sheetOf(book, args.sheet).id);
      return change(db, actor, workbook, [
        { type: 'deleteRows', sheet: id, start: args.from - 1, end: to - 1 },
      ]);
    },
  );

  register(
    'apply_operations',
    {
      title: 'Apply operations',
      description: APPLY_DESCRIPTION,
      inputSchema: z.object({
        file: fileArg,
        operations: z
          .array(z.record(z.string(), z.unknown()))
          .min(1)
          .max(MAX_OPERATIONS)
          .describe('The operations, applied in order as one change.'),
      }),
      annotations: changes,
    },
    async (args) => {
      const workbook = await open(args.file);
      const sheets: { id: string; name: string }[] = await workbook.read((book) => book.sheets());
      const ops = args.operations.map((given, index) => {
        // A sheet named rather than given by its ID: the ID, which is what the engine keeps. The
        // names are as the operations before this one leave them.
        const sheet = given['sheet'];
        const named =
          typeof sheet === 'string' && !sheets.some((s) => s.id === sheet)
            ? sheets.find((s) => s.name.toLowerCase() === sheet.toLowerCase())
            : undefined;
        const checked = checkOperation(
          credited(named === undefined ? given : { ...given, sheet: named.id }, actor),
        );
        if ('problem' in checked) {
          throw new Refusal(
            `Operation ${index + 1} of ${args.operations.length}: ${checked.problem}. Nothing was changed.`,
          );
        }
        const op = checked.op;
        if (op.type === 'addSheet' || op.type === 'addTab') {
          sheets.push({ id: op.id, name: op.name });
        }
        if (op.type === 'renameSheet') {
          const renamed = sheets.find((s) => s.id === op.sheet);
          if (renamed !== undefined) renamed.name = op.name;
        }
        return op;
      });
      return change(db, actor, workbook, ops);
    },
  );

  register(
    'read_page',
    {
      title: 'Read a page',
      description:
        'An HTML page of the workbook (a tab of kind "html", list_sheets): its whole HTML, with its styles and scripts, its bindings, each a name and the range of a sheet it reads, allowedDomains, the sites the workbook lets its pages reach, and comments, the comment threads on its elements: each one\'s id, element (its data-uid), whether it is resolved, and its messages, each with its id, author, text and at (an ISO 8601 time). Reply, resolve and start threads with apply_operations: replyComment {thread, id (new), text}, resolveThread {thread, resolved: true}, addComment {sheet, row: 0, col: 0, element, id (new), text}.',
      inputSchema: z.object({
        file: fileArg,
        page: z.string().min(1).describe('The page, by its name or ID.'),
      }),
      annotations: readOnly,
    },
    async (args) => {
      const workbook = await open(args.file);
      const read = await workbook.read((book, version) => {
        const tab = pageOf(book, args.page);
        const { html, bindings = [] } = book.page(tab.id);
        const names = new Map(book.sheets().map((s) => [s.id, s.name]));
        return {
          id: tab.id,
          page: tab.name,
          version,
          html,
          bindings: Object.fromEntries(
            bindings.map(({ name, source }) => [
              name,
              addressOf(names.get(source.sheet) ?? source.sheet, source.range),
            ]),
          ),
          allowedDomains: book.allowedDomains(),
          comments: book.comments(tab.id).map((thread) => ({
            id: thread.id,
            element: thread.element ?? null,
            resolved: thread.resolved,
            messages: thread.messages.map((message) => ({
              id: message.id,
              author: message.author,
              text: message.text,
              at: new Date(message.at).toISOString(),
            })),
          })),
        };
      });
      await workbook.readAt(read.id, [ORIGIN]);
      return read;
    },
  );

  register(
    'write_page',
    {
      title: 'Write a page',
      description: PAGE_DESCRIPTION,
      inputSchema: z.object({
        file: fileArg,
        page: z
          .string()
          .trim()
          .min(1)
          .max(31)
          .describe(
            'The page, by its name or ID. A name no tab has makes a new page of that name.',
          ),
        html: z
          .string()
          .describe(
            'The whole page: a document (<!doctype html>…) or a fragment, with its <style> and <script>s.',
          ),
        bindings: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            'Names for ranges of sheets the page reads, as {"revenue": "Sheet1!B2", "sales": "Data!A1:D20"}. Without it, the page keeps the bindings it has.',
          ),
        version: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe(
            'The version read_page gave when you read the page this HTML is made from: edits people made to its elements since are made in what you write too, instead of being lost.',
          ),
      }),
      annotations: changes,
    },
    async (args) => {
      const workbook = await open(args.file);
      // What changed since the agent read the page: edits made to its elements meanwhile.
      const since = args.version === undefined ? [] : await workbook.since(args.version);
      const ops = await workbook.read((book): Op[] => {
        const found = tabNamed(book, args.page);
        if (found !== undefined && found.kind !== 'html') {
          throw new Refusal(
            `"${found.name}" is a sheet, not an HTML page: name a page, or a new one.`,
          );
        }
        const id = found?.id ?? crypto.randomUUID();
        const bindings =
          args.bindings === undefined
            ? found === undefined
              ? []
              : (book.page(id).bindings ?? [])
            : Object.entries(args.bindings).map(([name, address]) => {
                const { sheet, address: cells } = splitAddress(address.trim(), undefined);
                if (sheet === undefined) {
                  throw new Refusal(
                    `The binding "${name}" names no sheet: write it as Sheet1!${cells}.`,
                  );
                }
                return {
                  name,
                  source: { sheet: sheetOf(book, sheet).id, range: rangeOfAddress(cells) },
                };
              });
        // With each edit to this page's elements made since the agent read it (decision 0022).
        // Nothing else: the bindings are of the workbook as it is now.
        let written: Op = { type: 'setPage', sheet: id, html: args.html, bindings };
        if (found !== undefined) {
          for (const placed of since) {
            for (const past of placed.ops) {
              if (ELEMENT_EDITS.has(past.type) && 'sheet' in past && past.sheet === id) {
                written = book.transform(written, past)[0] ?? written;
              }
            }
          }
        }
        return [
          ...(found === undefined
            ? [{ type: 'addTab', id, name: args.page, kind: 'html' } satisfies Op]
            : []),
          written,
        ];
      });
      return change(db, actor, workbook, ops);
    },
  );

  // A picture of a page (src/mcp/render.ts): its answer is an image, not JSON.
  server.registerTool(
    'render_page',
    RENDER_PAGE,
    guarded(
      renderPage({
        db,
        actor,
        ...render,
        async find(file, page) {
          const workbook = await open(file);
          const tab = await workbook.read((book) => pageOf(book, page));
          await workbook.readAt(tab.id, [ORIGIN]);
          return { file: workbook.file, tab };
        },
      }),
    ) as never,
  );

  register(
    'operation_schema',
    {
      title: 'Describe an operation',
      description:
        'The JSON Schema of one type of operation for apply_operations: its fields, what they mean, and the types they use.',
      inputSchema: z.object({
        type: z.string().describe(`One of: ${OPERATION_TYPES.join(', ')}.`),
      }),
      annotations: readOnly,
    },
    async ({ type }) => {
      const found = operationSchema(type);
      if (found === undefined) {
        throw new Refusal(
          `There is no operation "${type}". The types are: ${OPERATION_TYPES.join(', ')}.`,
        );
      }
      return Promise.resolve(found);
    },
  );

  return server;
}

/** The cell an address names (`B2`), or why not. */
function anchorOf(address: string): { row: number; col: number } {
  try {
    return fromA1(address.split(':')[0] ?? address);
  } catch {
    throw new Refusal(`"${address}" is not a cell's address, as B2.`);
  }
}
