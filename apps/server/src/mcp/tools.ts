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
import { RoomsUnavailable } from './room.ts';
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

/** Why a tool did nothing, as a tool error the agent can act on. */
class Refusal extends Error {}

function refused(message: string): Result {
  return { content: [{ type: 'text', text: message }], isError: true };
}

/** Runs a tool, its refusals (and the engine's) answered as tool errors that say why. */
function tool<A>(run: (args: A) => Promise<unknown>): (args: A) => Promise<Result> {
  return async (args) => {
    try {
      return answer(await run(args));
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

/** The sheet named (by ID, or name without case), or the first visible one. */
function sheetOf(workbook: Workbook, sheet: string | undefined): SheetInfo {
  const sheets = workbook.sheets();
  if (sheet === undefined) {
    const first = sheets.find((s) => !s.hidden) ?? sheets[0];
    if (first === undefined) throw new Refusal('The workbook has no sheets.');
    return first;
  }
  const found =
    sheets.find((s) => s.id === sheet) ??
    sheets.find((s) => s.name.toLowerCase() === sheet.toLowerCase());
  if (found === undefined) {
    throw new Refusal(
      `There is no sheet "${sheet}". The sheets are: ${sheets.map((s) => `"${s.name}"`).join(', ')}.`,
    );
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
export function mcpServer(db: D1Database, access: WorkbookAccess, actor: Actor): McpServer {
  const server = new McpServer(
    { name: 'usual-office', title: 'Usual Office', version: '1.0.0' },
    {
      instructions:
        'Workbooks in Usual Office, a spreadsheet app like Excel. list_files gives the files you may open; read with read_range, sheet_summary and find; change with set_values, insert_rows, delete_rows or apply_operations. Your changes are shown live to people who have the file open, credited to you for the person you act for.',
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
        'A workbook\'s tabs, in order: each one\'s ID, name, kind, whether it is hidden, and its used range. The kind is "sheet" for a grid of cells, the only kind yet: a workbook will hold tabs of other kinds too, which have no cells.',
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
              ? { sheets: book.sheets().map((s) => book.sheetSummary(s.id)) }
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
        const sheets = args.sheet === undefined ? book.sheets() : [sheetOf(book, args.sheet)];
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
        const checked = checkOperation(named === undefined ? given : { ...given, sheet: named.id });
        if ('problem' in checked) {
          throw new Refusal(
            `Operation ${index + 1} of ${args.operations.length}: ${checked.problem}. Nothing was changed.`,
          );
        }
        const op = checked.op;
        if (op.type === 'addSheet') sheets.push({ id: op.id, name: op.name });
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
