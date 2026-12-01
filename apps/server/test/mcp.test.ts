// The MCP endpoint's tools, driven by the SDK's MCP client as an agent signed in for a person,
// on workbooks kept in memory (the test hook, in place of the workbooks' rooms).

import type { Client } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { call, connect, mcpClient, ok, refusal } from './agents.ts';
import { AGENT_ORIGIN, type Server, startServer } from './worker.ts';

let server: Server;
beforeAll(async () => {
  server = await startServer({ origin: AGENT_ORIGIN });
});
afterAll(() => server.dispose());

let agent: Client;
let file: string;
beforeEach(async () => {
  await server.reset();
  const { tokens } = await connect(server, 'sam@example.com', 'Claude');
  agent = await mcpClient(server, tokens.access_token);
  file = ((await ok(agent, 'create_file', { name: 'Budget' })).file as { id: string }).id;
});

type Placed = {
  author: { id: string; name: string };
  device: string;
  count: number;
  ops: unknown[];
};

async function placed(id = file): Promise<Placed[]> {
  const response = await server.fetch(`/mcp/memory/changes?file=${id}`);
  return ((await response.json()) as { changes: Placed[] }).changes;
}

test('lists its tools, each with a description and its arguments', async () => {
  const { tools } = await agent.listTools();
  expect(tools.map((tool) => tool.name)).toEqual([
    'list_files',
    'create_file',
    'list_sheets',
    'read_range',
    'sheet_summary',
    'find',
    'set_values',
    'insert_rows',
    'delete_rows',
    'apply_operations',
    'read_page',
    'write_page',
    'render_page',
    'operation_schema',
  ]);
  for (const tool of tools) {
    expect(tool.description?.length).toBeGreaterThan(20);
    expect(tool.inputSchema.type).toBe('object');
  }
  expect(tools.find((tool) => tool.name === 'read_range')?.annotations?.readOnlyHint).toBe(true);
});

describe('files', () => {
  test('create_file makes a workbook owned by the person, which list_files gives', async () => {
    const { files } = (await ok(agent, 'list_files')) as { files: Record<string, unknown>[] };
    expect(files).toEqual([
      {
        id: file,
        name: 'Budget',
        owner: 'sam@example.com',
        role: 'edit',
        updatedAt: expect.any(String),
      },
    ]);
    const row = await server.db
      .prepare('SELECT owner_id, name FROM files WHERE id = ?1')
      .bind(file)
      .first<{ owner_id: string; name: string }>();
    const sam = await server.db
      .prepare("SELECT id FROM accounts WHERE email = 'sam@example.com'")
      .first('id');
    expect(row).toEqual({ owner_id: sam, name: 'Budget' });
  });

  test("list_files gives files shared with the person too, with their role, and not others'", async () => {
    const kim = await connect(server, 'kim@example.com');
    const kimAgent = await mcpClient(server, kim.tokens.access_token);
    const shared = ((await ok(kimAgent, 'create_file', { name: 'Shared' })).file as { id: string })
      .id;
    await ok(kimAgent, 'create_file', { name: 'Private' });
    const sam = await server.db
      .prepare("SELECT id FROM accounts WHERE email = 'sam@example.com'")
      .first('id');
    await server.db
      .prepare(
        "INSERT INTO file_access (file_id, account_id, role, created_at) VALUES (?1, ?2, 'view', 0)",
      )
      .bind(shared, sam)
      .run();
    const { files } = (await ok(agent, 'list_files')) as {
      files: { name: string; role: string; owner: string }[];
    };
    expect(
      files
        .map(({ name, role, owner }) => ({ name, role, owner }))
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    ).toEqual([
      { name: 'Budget', role: 'edit', owner: 'sam@example.com' },
      { name: 'Shared', role: 'view', owner: 'kim@example.com' },
    ]);
  });

  test("a file the person may not open is not found, as one that doesn't exist", async () => {
    const kim = await connect(server, 'kim@example.com');
    const kimAgent = await mcpClient(server, kim.tokens.access_token);
    const theirs = ((await ok(kimAgent, 'create_file', { name: 'Theirs' })).file as { id: string })
      .id;
    const message = `There is no file "${theirs}" that this agent may open. list_files gives them.`;
    expect(await refusal(agent, 'list_sheets', { file: theirs })).toBe(message);
    expect(
      await refusal(agent, 'set_values', { file: theirs, anchor: 'A1', values: [['x']] }),
    ).toBe(message);
    expect(await refusal(agent, 'list_sheets', { file: 'nothing' })).toContain(
      'There is no file "nothing"',
    );
  });

  test('a view-only file can be read, and every change to it is refused', async () => {
    const kim = await connect(server, 'kim@example.com');
    const kimAgent = await mcpClient(server, kim.tokens.access_token);
    const shared = ((await ok(kimAgent, 'create_file', { name: 'Report' })).file as { id: string })
      .id;
    await ok(kimAgent, 'set_values', { file: shared, anchor: 'A1', values: [['kept']] });
    const sam = await server.db
      .prepare("SELECT id FROM accounts WHERE email = 'sam@example.com'")
      .first('id');
    await server.db
      .prepare(
        "INSERT INTO file_access (file_id, account_id, role, created_at) VALUES (?1, ?2, 'view', 0)",
      )
      .bind(shared, sam)
      .run();
    expect(await ok(agent, 'read_range', { file: shared, range: 'A1' })).toMatchObject({
      values: [['kept']],
    });
    const message = 'This agent may only view "Report": it cannot change it.';
    expect(
      await refusal(agent, 'set_values', { file: shared, anchor: 'A1', values: [['x']] }),
    ).toBe(message);
    expect(await refusal(agent, 'insert_rows', { file: shared, before: 1 })).toBe(message);
    expect(await refusal(agent, 'delete_rows', { file: shared, from: 1 })).toBe(message);
    const op = { type: 'setCell', sheet: 'Sheet1', row: 0, col: 0, input: 'x' };
    expect(await refusal(agent, 'apply_operations', { file: shared, operations: [op] })).toBe(
      message,
    );
    expect(await placed(shared)).toHaveLength(1);
  });
});

describe('reading', () => {
  beforeEach(async () => {
    await ok(agent, 'set_values', {
      file,
      anchor: 'A1',
      values: [
        ['Item', 'Price', 'Count', 'Total'],
        ['Pens', 2.5, 4, '=B2*C2'],
        ['Paper', 6, 2, '=B3*C3'],
        ['Sum', null, null, '=SUM(D2:D3)'],
        ['Bad', null, null, '=1/0'],
      ],
    });
  });

  test('list_sheets gives the tabs, each with its kind, and a grid with its used range', async () => {
    expect(await ok(agent, 'list_sheets', { file })).toEqual({
      sheets: [{ id: 'sheet-1', name: 'Sheet1', kind: 'sheet', hidden: false, used: 'A1:D5' }],
    });
  });

  test('read_range gives values and formulas, by address', async () => {
    expect(await ok(agent, 'read_range', { file, range: 'A1:D5' })).toEqual({
      sheet: 'Sheet1',
      range: 'A1:D5',
      values: [
        ['Item', 'Price', 'Count', 'Total'],
        ['Pens', 2.5, 4, 10],
        ['Paper', 6, 2, 12],
        ['Sum', null, null, 22],
        ['Bad', null, null, '#DIV/0!'],
      ],
      formulas: [
        [null, null, null, null],
        [null, null, null, '=B2*C2'],
        [null, null, null, '=B3*C3'],
        [null, null, null, '=SUM(D2:D3)'],
        [null, null, null, '=1/0'],
      ],
    });
  });

  test('read_range gives formats and shown text when asked, on a sheet named in the address', async () => {
    await ok(agent, 'apply_operations', {
      file,
      operations: [
        {
          type: 'setFormat',
          sheet: 'Sheet1',
          range: { startRow: 1, startCol: 1, endRow: 1, endCol: 1 },
          format: { bold: true, numberFormat: { kind: 'currency' } },
        },
      ],
    });
    const read = await ok(agent, 'read_range', {
      file,
      range: 'Sheet1!B2:C2',
      include: ['formats', 'text'],
    });
    expect(read).toEqual({
      sheet: 'Sheet1',
      range: 'B2:C2',
      formats: [[{ bold: true, numberFormat: { kind: 'currency' } }, null]],
      text: [['$2.50', '4']],
    });
  });

  test('whole columns are read to the used end; too many cells, an unknown sheet or address are refused', async () => {
    expect(await ok(agent, 'read_range', { file, range: 'D:D', include: ['values'] })).toEqual({
      sheet: 'Sheet1',
      range: 'D1:D5',
      values: [['Total'], [10], [12], [22], ['#DIV/0!']],
    });
    expect(await refusal(agent, 'read_range', { file, range: 'A1:Z1000' })).toBe(
      'A1:Z1000 is 26,000 cells: read at most 20,000 at a time, in smaller ranges.',
    );
    expect(await refusal(agent, 'read_range', { file, range: 'A1', sheet: 'Other' })).toBe(
      'There is no sheet "Other". The sheets are: "Sheet1".',
    );
    expect(await refusal(agent, 'read_range', { file, range: 'not an address' })).toMatch(
      /\[[a-z_]+\]$/,
    );
  });

  test("sheet_summary gives one sheet's summary, or every sheet's", async () => {
    const one = await ok(agent, 'sheet_summary', { file, sheet: 'sheet1' });
    expect(one).toMatchObject({
      id: 'sheet-1',
      name: 'Sheet1',
      used: 'A1:D5',
      cells: 16,
      formulas: 4,
    });
    const all = (await ok(agent, 'sheet_summary', { file })) as { sheets: unknown[] };
    expect(all.sheets).toEqual([one]);
  });

  test('find looks in values or formulas, with or without case, in part or the whole cell', async () => {
    expect(await ok(agent, 'find', { file, text: 'pa' })).toEqual({
      matches: [{ sheet: 'Sheet1', cell: 'A3', value: 'Paper' }],
      more: false,
    });
    expect(
      ((await ok(agent, 'find', { file, text: 'pa', match_case: true })) as { matches: [] })
        .matches,
    ).toEqual([]);
    expect(await ok(agent, 'find', { file, text: 'SUM(', look_in: 'formulas' })).toEqual({
      matches: [{ sheet: 'Sheet1', cell: 'D4', value: '22', formula: '=SUM(D2:D3)' }],
      more: false,
    });
    const whole = (await ok(agent, 'find', { file, text: '2', whole_cell: true })) as {
      matches: { cell: string }[];
    };
    expect(whole.matches.map((match) => match.cell)).toEqual(['C3']);
    const limited = (await ok(agent, 'find', { file, text: 'e', limit: 2 })) as {
      matches: unknown[];
      more: boolean;
    };
    expect(limited.matches).toHaveLength(2);
    expect(limited.more).toBe(true);
  });
});

describe('changing', () => {
  test('set_values types inputs from an anchor; null leaves a cell, "" empties it', async () => {
    await ok(agent, 'set_values', {
      file,
      anchor: 'B2',
      values: [
        ['a', 'b'],
        ['c', 'd'],
      ],
    });
    const result = await ok(agent, 'set_values', {
      file,
      anchor: 'B2',
      values: [
        [null, ''],
        [true, 0.5],
        ['=B3', '007'],
      ],
    });
    expect(result).toEqual({ applied: 5, version: 2 });
    expect(await ok(agent, 'read_range', { file, range: 'B2:C4', include: ['values'] })).toEqual({
      sheet: 'Sheet1',
      range: 'B2:C4',
      values: [
        ['a', null],
        [true, 0.5],
        [true, 7],
      ],
    });
  });

  test("every change is one envelope, credited to the agent for its person, counted by the agent's device", async () => {
    await ok(agent, 'set_values', { file, anchor: 'A1', values: [['one', 'two']] });
    await ok(agent, 'insert_rows', { file, before: 1, count: 2 });
    const changes = await placed();
    expect(changes).toHaveLength(2);
    const connection = await server.db
      .prepare('SELECT id FROM agent_connections')
      .first<string>('id');
    for (const [count, change] of changes.entries()) {
      expect(change.author).toEqual({
        id: `agent:${connection}`,
        name: 'Claude (for sam@example.com)',
      });
      expect(change.device).toBe(`agent:${connection}`);
      expect(change.count).toBe(count);
    }
    expect(changes[0]?.ops).toHaveLength(2);
    expect(changes[1]?.ops).toEqual([{ type: 'insertRows', sheet: 'sheet-1', at: 0, count: 2 }]);
  });

  test('insert_rows and delete_rows move what is below, by row numbers', async () => {
    await ok(agent, 'set_values', {
      file,
      anchor: 'A1',
      values: [['1'], ['2'], ['3'], ['=SUM(A1:A3)']],
    });
    await ok(agent, 'insert_rows', { file, before: 2, count: 2 });
    expect(
      await ok(agent, 'read_range', { file, range: 'A1:A6', include: ['values', 'formulas'] }),
    ).toMatchObject({
      values: [[1], [null], [null], [2], [3], [6]],
      formulas: [[null], [null], [null], [null], [null], ['=SUM(A1:A5)']],
    });
    await ok(agent, 'delete_rows', { file, from: 2, to: 3 });
    expect(
      await ok(agent, 'read_range', { file, range: 'A:A', include: ['formulas'] }),
    ).toMatchObject({
      range: 'A1:A4',
      formulas: [[null], [null], [null], ['=SUM(A1:A3)']],
    });
    expect(await refusal(agent, 'delete_rows', { file, from: 3, to: 2 })).toBe(
      '"to" is before "from".',
    );
  });

  test('apply_operations applies operations as one change, sheets by name or ID', async () => {
    const result = await ok(agent, 'apply_operations', {
      file,
      operations: [
        { type: 'addSheet', id: 'summary', name: 'Summary' },
        { type: 'setCell', sheet: 'Summary', row: 0, col: 0, input: '=Sheet1!A1&"!"' },
        { type: 'setCell', sheet: 'sheet-1', row: 0, col: 0, input: 'Hi' },
        { type: 'freeze', sheet: 'Summary', rows: 1, columns: 0 },
      ],
    });
    expect(result).toEqual({ applied: 4, version: 1 });
    expect(
      await ok(agent, 'read_range', { file, range: "'Summary'!A1", include: ['values'] }),
    ).toMatchObject({
      values: [['Hi!']],
    });
    expect(await ok(agent, 'list_sheets', { file })).toMatchObject({
      sheets: [{ name: 'Sheet1' }, { id: 'summary', name: 'Summary' }],
    });
  });

  test('an operation that is not one is refused before the engine, saying which and why', async () => {
    const text = await refusal(agent, 'apply_operations', {
      file,
      operations: [
        { type: 'setCell', sheet: 'Sheet1', row: 0, col: 0, input: 'fine' },
        { type: 'setCell', sheet: 'Sheet1', row: -1, col: 0 },
      ],
    });
    expect(text).toMatch(
      /^Operation 2 of 2: "setCell" is not right \(.+\); operation_schema says its fields\. Nothing was changed\.$/,
    );
    expect(
      await refusal(agent, 'apply_operations', { file, operations: [{ type: 'paint' }] }),
    ).toBe(
      'Operation 1 of 1: there is no operation "paint" (operation_schema lists them). Nothing was changed.',
    );
    expect(await placed()).toEqual([]);
  });

  test('a change the engine refuses changes nothing, and says why', async () => {
    await ok(agent, 'set_values', { file, anchor: 'A1', values: [['kept']] });
    const text = await refusal(agent, 'apply_operations', {
      file,
      operations: [
        { type: 'setCell', sheet: 'Sheet1', row: 0, col: 0, input: 'not kept' },
        { type: 'removeSheet', sheet: 'Sheet1' },
      ],
    });
    expect(text).toMatch(/^The change was refused, and nothing was changed: .+ \[[a-z_]+\]$/);
    expect(await ok(agent, 'read_range', { file, range: 'A1', include: ['values'] })).toMatchObject(
      {
        values: [['kept']],
      },
    );
    expect(await placed()).toHaveLength(1);
  });

  test('set_values refuses more than it may write, and an anchor that is not a cell', async () => {
    const row = Array.from({ length: 200 }, () => 'x');
    const values = Array.from({ length: 101 }, () => row);
    expect(await refusal(agent, 'set_values', { file, anchor: 'A1', values })).toBe(
      'That is 20,200 cells: set at most 20,000 at a time.',
    );
    expect(await refusal(agent, 'set_values', { file, anchor: 'nowhere', values: [['x']] })).toBe(
      '"nowhere" is not a cell\'s address, as B2.',
    );
  });

  test('operation_schema gives one type of operation, with the definitions it uses', async () => {
    const schema = await ok(agent, 'operation_schema', { type: 'setFormat' });
    expect(schema).toMatchObject({
      type: 'object',
      required: expect.arrayContaining(['type', 'sheet', 'range', 'format']),
    });
    expect(Object.keys(schema['$defs'] as object)).toEqual(
      expect.arrayContaining(['Range', 'FormatPatch']),
    );
    expect(await refusal(agent, 'operation_schema', { type: 'paint' })).toMatch(
      /^There is no operation "paint"\. The types are: setCell, /,
    );
  });

  test('arguments that do not fit a tool are refused', async () => {
    const result = await call(agent, 'set_values', { file, anchor: 'A1', values: 'x' });
    expect(result.error).toBe(true);
  });
});

describe('pages', () => {
  beforeEach(async () => {
    await ok(agent, 'set_values', {
      file,
      anchor: 'A1',
      values: [
        ['Revenue', 1200],
        ['Costs', 400],
      ],
    });
  });

  test('write_page makes a page reading a sheet, which list_sheets and read_page give', async () => {
    const html = '<h1>Revenue <span data-bind="revenue"></span></h1>';
    expect(
      await ok(agent, 'write_page', {
        file,
        page: 'Report',
        html,
        bindings: { revenue: 'Sheet1!B1', figures: 'Sheet1!A1:B2' },
      }),
    ).toMatchObject({ applied: 2 });
    const { sheets } = (await ok(agent, 'list_sheets', { file })) as {
      sheets: { name: string; kind: string }[];
    };
    expect(sheets.map(({ name, kind }) => [name, kind])).toEqual([
      ['Sheet1', 'sheet'],
      ['Report', 'html'],
    ]);
    // Its elements given IDs (decision 0022).
    expect(await ok(agent, 'read_page', { file, page: 'report' })).toMatchObject({
      page: 'Report',
      html: '<h1 data-uid="u1">Revenue <span data-uid="u2" data-bind="revenue"></span></h1>',
      bindings: { revenue: 'Sheet1!B1', figures: 'Sheet1!A1:B2' },
    });
    // Written again without bindings, it keeps them; its bindings follow rows inserted.
    await ok(agent, 'write_page', { file, page: 'Report', html: '<p data-bind="revenue"></p>' });
    await ok(agent, 'insert_rows', { file, before: 1 });
    expect(await ok(agent, 'read_page', { file, page: 'Report' })).toMatchObject({
      html: '<p data-uid="u1" data-bind="revenue"></p>',
      bindings: { revenue: 'Sheet1!B2', figures: 'Sheet1!A2:B3' },
    });
  });

  test('a page written from a version keeps the edits made to its elements since', async () => {
    await ok(agent, 'write_page', { file, page: 'Report', html: '<h1>Revenue</h1><p>Old</p>' });
    const read = (await ok(agent, 'read_page', { file, page: 'Report' })) as { version: number };
    // Someone styles the heading meanwhile.
    await ok(agent, 'apply_operations', {
      file,
      operations: [
        { type: 'setElementStyle', sheet: 'Report', element: 'u1', styles: { color: '#0f7c41' } },
      ],
    });
    // Written from what was read: the heading keeps its ID, and the style made since.
    await ok(agent, 'write_page', {
      file,
      page: 'Report',
      version: read.version,
      html: '<h1 data-uid="u1">Revenue</h1><p data-uid="u2">New</p>',
    });
    expect(await ok(agent, 'read_page', { file, page: 'Report' })).toMatchObject({
      html: '<h1 data-uid="u1" style="color: #0f7c41">Revenue</h1><p data-uid="u2">New</p>',
    });
    // Written without the version, it is the page as given.
    await ok(agent, 'write_page', { file, page: 'Report', html: '<h1 data-uid="u1">Revenue</h1>' });
    expect(await ok(agent, 'read_page', { file, page: 'Report' })).toMatchObject({
      html: '<h1 data-uid="u1">Revenue</h1>',
    });
  });

  test('a page has no cells, and a sheet is no page: each tool says which to use', async () => {
    await ok(agent, 'write_page', { file, page: 'Report', html: '<p>Hi</p>' });
    expect(await refusal(agent, 'read_range', { file, range: 'Report!A1' })).toContain('read_page');
    expect(
      await refusal(agent, 'set_values', { file, sheet: 'Report', anchor: 'A1', values: [['x']] }),
    ).toContain('has no cells');
    expect(await refusal(agent, 'read_page', { file, page: 'Sheet1' })).toContain('read_range');
    expect(await refusal(agent, 'write_page', { file, page: 'Sheet1', html: '' })).toContain(
      'not an HTML page',
    );
    expect(
      await refusal(agent, 'write_page', { file, page: 'Other', html: '', bindings: { a: 'B2' } }),
    ).toContain('Sheet1!B2');
    expect(await refusal(agent, 'read_page', { file, page: 'Nope' })).toContain('"Report"');
    // Without a sheet named, the cell tools use the first sheet, not a page before it.
    await ok(agent, 'apply_operations', {
      file,
      operations: [{ type: 'moveSheet', sheet: 'Report', to: 0 }],
    });
    expect(await ok(agent, 'read_range', { file, range: 'A1' })).toMatchObject({ sheet: 'Sheet1' });
  });

  test("an agent starts, replies to and resolves threads on a page's elements, which read_page gives", async () => {
    await ok(agent, 'write_page', { file, page: 'Report', html: '<h1>Revenue</h1><p>Body</p>' });
    expect(await ok(agent, 'read_page', { file, page: 'Report' })).toMatchObject({ comments: [] });
    // Its author and time are the agent's and now, whatever it gave.
    const before = Date.now();
    await ok(agent, 'apply_operations', {
      file,
      operations: [
        {
          type: 'addComment',
          sheet: 'Report',
          row: 0,
          col: 0,
          element: 'u1',
          id: 't1',
          text: 'Too long?',
        },
        { type: 'replyComment', thread: 't1', id: 't2', author: 'Someone else', text: 'No', at: 0 },
      ],
    });
    const read = (await ok(agent, 'read_page', { file, page: 'Report' })) as {
      comments: { messages: { author: string; at: string }[] }[];
    };
    expect(read.comments).toEqual([
      {
        id: 't1',
        element: 'u1',
        resolved: false,
        messages: [
          {
            id: 't1',
            author: expect.stringContaining('sam@example.com'),
            text: 'Too long?',
            at: expect.any(String),
          },
          {
            id: 't2',
            author: expect.stringContaining('sam@example.com'),
            text: 'No',
            at: expect.any(String),
          },
        ],
      },
    ]);
    for (const message of read.comments[0]?.messages ?? []) {
      expect(Date.parse(message.at)).toBeGreaterThanOrEqual(before - 1000);
    }
    // Resolved; and a thread stays when its element is taken out.
    await ok(agent, 'apply_operations', {
      file,
      operations: [
        { type: 'resolveThread', thread: 't1', resolved: true },
        { type: 'removeElement', sheet: 'Report', element: 'u1' },
      ],
    });
    expect(await ok(agent, 'read_page', { file, page: 'Report' })).toMatchObject({
      comments: [{ id: 't1', element: 'u1', resolved: true }],
    });
    // A comment on a page is on an element, at row 0, column 0.
    expect(
      await refusal(agent, 'apply_operations', {
        file,
        operations: [
          {
            type: 'addComment',
            sheet: 'Report',
            row: 1,
            col: 0,
            element: 'u2',
            id: 't3',
            text: 'Hi',
          },
        ],
      }),
    ).toContain('row 0, column 0');
  });
});

test("without the test hook, the tools work on the server's workbooks, in their rooms", async () => {
  const rooms = await startServer({ origin: AGENT_ORIGIN, memoryWorkbooks: false });
  try {
    const { tokens } = await connect(rooms, 'sam@example.com');
    const client = await mcpClient(rooms, tokens.access_token);
    expect(await ok(client, 'list_files')).toEqual({ files: [] });
    const made = (await ok(client, 'create_file', { name: 'Budget' })).file as { id: string };
    expect(await ok(client, 'list_files')).toMatchObject({ files: [{ id: made.id }] });
    await ok(client, 'set_values', { file: made.id, anchor: 'A1', values: [['2'], ['=A1*3']] });
    expect(await ok(client, 'read_range', { file: made.id, range: 'A1:A2' })).toMatchObject({
      values: [[2], [6]],
    });
    // A change the engine refuses comes back as the tool's error, and changes nothing.
    expect(
      await refusal(client, 'apply_operations', {
        file: made.id,
        operations: [{ type: 'removeSheet', sheet: 'Sheet1' }],
      }),
    ).toBeTruthy();
    expect(await ok(client, 'read_range', { file: made.id, range: 'A2' })).toMatchObject({
      values: [[6]],
    });
  } finally {
    await rooms.dispose();
  }
});
