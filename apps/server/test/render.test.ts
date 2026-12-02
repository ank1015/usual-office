// render_page (decision 0024, spec/pages/data.md, PAGES-RENDER-001 and 002), on workbooks in
// memory, with the test hook's stand-in for the browser: it opens nothing, and gives the address
// it was asked to open, whose key the tests then use as the browser would. The picture itself, in
// a real browser, is apps/server/e2e/render.spec.ts's.

import type { Client } from '@modelcontextprotocol/client';
import { Workbook } from '@usual-office/core';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { agentLink, connect, makeFile, mcpClient, refusal, script } from './agents.ts';
import { AGENT_ORIGIN, type Server, startServer } from './worker.ts';

const HTML = '<h1>Revenue <span id="revenue"></span></h1>';
/** Adds a page to a file, by a script: its ID. */
async function addPage(agent: Client, file: string, name: string, html: string): Promise<string> {
  const { result } = await script(
    agent,
    `const wb = await workbooks.open(${JSON.stringify(file)});
     return wb.addPage(${JSON.stringify(name)}, { html: ${JSON.stringify(html)} }).id;`,
  );
  return result as string;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

type Content = { type: string; text?: string; data?: string; mimeType?: string };
type Report = {
  width: number;
  height: number;
  errors: unknown[];
  timedOut: boolean;
  address: string;
};

/** render_page's answer: its picture's bytes, and its report. */
async function render(
  agent: Client,
  args: Record<string, unknown>,
): Promise<{ png: Buffer; report: Report }> {
  const result = await agent.callTool({ name: 'render_page', arguments: args });
  const content = result.content as Content[];
  if (result.isError === true) {
    throw new Error(`render_page was refused: ${content.map((c) => c.text).join('')}`);
  }
  const [image, text] = content;
  expect(image).toMatchObject({ type: 'image', mimeType: 'image/png' });
  expect(text?.type).toBe('text');
  return {
    png: Buffer.from(image?.data ?? '', 'base64'),
    report: JSON.parse(text?.text ?? '') as Report,
  };
}

/** The key in the address the browser was to open. */
function keyOf(address: string): string {
  const match = /^http:\/\/localhost\/#\/render\/([A-Za-z0-9_-]+)$/.exec(address);
  if (match?.[1] === undefined) throw new Error(`Not a render address: ${address}`);
  return match[1];
}

describe('with a browser', () => {
  let server: Server;
  beforeAll(async () => {
    server = await startServer({ origin: AGENT_ORIGIN, rendering: 'stand-in' });
  });
  afterAll(() => server.dispose());

  let agent: Client;
  let session: string;
  let file: string;
  let page: string;
  beforeEach(async () => {
    await server.reset();
    const connected = await connect(server, 'sam@example.com', 'Claude');
    session = connected.session;
    agent = await mcpClient(server, connected.tokens.access_token);
    file = await makeFile(agent, 'Budget', [['Revenue', 1200]]);
    page = await addPage(agent, file, 'Summary', HTML);
  });

  test('it is listed, read only, with what it gives and when to use it', async () => {
    const { tools } = await agent.listTools();
    const tool = tools.find((t) => t.name === 'render_page');
    expect(tool?.description).toContain('after a script you ran with the run tool changes a page');
    expect(tool?.description).toContain('page.setHtml');
    expect(tool?.description).not.toMatch(/write_page|apply_operations|list_files/);
    expect(tool?.annotations?.readOnlyHint).toBe(true);
    expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual(['file', 'page', 'width']);
  });

  test("gives a PNG and the page's report, at 1280 wide unless asked", async () => {
    const { png, report } = await render(agent, { file, page: 'Summary' });
    expect([...png.subarray(0, 8)]).toEqual(PNG);
    expect(report).toEqual({
      width: 1280,
      height: 800,
      errors: [],
      timedOut: false,
      address: expect.stringMatching(/^http:\/\/localhost\/#\/render\//),
    });
    expect((await render(agent, { file, page: page, width: 390 })).report.width).toBe(390);
    expect((await render(agent, { file, page: 'summary', width: 320 })).report.width).toBe(320);
    expect((await render(agent, { file, page: 'Summary', width: 1920 })).report.width).toBe(1920);
  });

  test("the address's key opens the page's workbook as it is now, with no account", async () => {
    const { report } = await render(agent, { file, page: 'Summary' });
    const response = await server.fetch(`/api/render/${keyOf(report.address)}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = (await response.json()) as { page: string; version: number; file: string };
    expect(body.page).toBe(page);
    expect(body.version).toBe(2);
    using workbook = Workbook.fromJson(body.file);
    expect(workbook.page(page).html).toContain('id="revenue"');
    expect(workbook.cells(workbook.sheets()[0]?.id ?? '')).toContainEqual(
      expect.objectContaining({ row: 0, col: 1, input: '1200' }),
    );
    // Only its hash is kept, with the file and page it is for, for a minute.
    const rows = await server.db
      .prepare('SELECT key_hash, file_id, page_id, expires_at FROM render_keys')
      .all<{ key_hash: string; file_id: string; page_id: string; expires_at: number }>();
    expect(rows.results).toEqual([
      {
        key_hash: expect.stringMatching(/^[0-9a-f]{64}$/),
        file_id: file,
        page_id: page,
        expires_at: expect.any(Number),
      },
    ]);
    const [row] = rows.results;
    expect(row?.key_hash).not.toContain(keyOf(report.address));
    expect((row?.expires_at ?? 0) - Date.now()).toBeGreaterThan(50_000);
    expect((row?.expires_at ?? 0) - Date.now()).toBeLessThanOrEqual(60_000);
  });

  test('a key works for a minute only, and only as itself', async () => {
    const { report } = await render(agent, { file, page: 'Summary' });
    const key = keyOf(report.address);
    expect((await server.fetch(`/api/render/${key}`)).status).toBe(200);
    expect((await server.fetch(`/api/render/${key}`, { method: 'POST' })).status).toBe(405);
    // Another key, a key changed by a letter, and what is no key at all.
    const other = `${key.slice(0, -1)}${key.endsWith('A') ? 'B' : 'A'}`;
    for (const wrong of [other, 'nothing', `${key}x`, '']) {
      const response = await server.fetch(`/api/render/${wrong}`);
      expect(response.status).toBe(404);
    }
    // Its minute over.
    await server.db
      .prepare('UPDATE render_keys SET expires_at = ?1')
      .bind(Date.now() - 1)
      .run();
    const expired = await server.fetch(`/api/render/${key}`);
    expect(expired.status).toBe(404);
    expect(await expired.json()).toEqual({ error: 'not_found' });
    // Keys past their time go when the next is made.
    await render(agent, { file, page: 'Summary' });
    expect(await server.db.prepare('SELECT COUNT(*) AS n FROM render_keys').first('n')).toBe(1);
  });

  test("a key is for its file: never another's, and nothing once its file is gone", async () => {
    const other = await makeFile(agent, 'Other');
    await addPage(agent, other, 'Summary', '<p>Other</p>');
    const first = keyOf((await render(agent, { file, page: 'Summary' })).report.address);
    const second = keyOf((await render(agent, { file: other, page: 'Summary' })).report.address);
    const one = (await (await server.fetch(`/api/render/${first}`)).json()) as { file: string };
    const two = (await (await server.fetch(`/api/render/${second}`)).json()) as { file: string };
    expect(one.file).toContain('Revenue');
    expect(one.file).not.toContain('Other');
    expect(two.file).toContain('Other');
    expect(two.file).not.toContain('Revenue');
    await server.db.prepare('DELETE FROM files WHERE id = ?1').bind(file).run();
    expect((await server.fetch(`/api/render/${first}`)).status).toBe(404);
    expect((await server.fetch(`/api/render/${second}`)).status).toBe(200);
  });

  test('an agent that may only view the file sees its pages', async () => {
    const { token } = await agentLink(server, session, file, 'view');
    const viewer = await mcpClient(server, token);
    const { png } = await render(viewer, { file, page: 'Summary' });
    expect([...png.subarray(0, 8)]).toEqual(PNG);
  });

  test('a width out of range, a file it may not read, and a tab that is not a page are refused', async () => {
    for (const width of [319, 1921, 640.5]) {
      expect(await refusal(agent, 'render_page', { file, page: 'Summary', width })).toMatch(
        /width/,
      );
    }
    expect(await refusal(agent, 'render_page', { file, page: 'Summary', width: 100 })).toContain(
      '320 to 1920',
    );
    expect(await refusal(agent, 'render_page', { file: 'nope', page: 'Summary' })).toContain(
      'There is no file "nope" that this agent may open',
    );
    // Another person's file is not found, as one that does not exist.
    const kim = await connect(server, 'kim@example.com', 'Claude');
    const kims = await mcpClient(server, kim.tokens.access_token);
    expect(await refusal(kims, 'render_page', { file, page: 'Summary' })).toContain(
      `There is no file "${file}" that this agent may open`,
    );
    // An agent link opens its one file only.
    const other = await makeFile(agent, 'Other');
    const { token } = await agentLink(server, session, other, 'view');
    const linked = await mcpClient(server, token);
    expect(await refusal(linked, 'render_page', { file, page: 'Summary' })).toContain(
      'There is no file',
    );
    expect(await refusal(agent, 'render_page', { file, page: 'Sheet1' })).toContain(
      '"Sheet1" is a sheet, not an HTML page',
    );
    expect(await refusal(agent, 'render_page', { file, page: 'Nope' })).toContain(
      'The pages are: "Summary"',
    );
    // Nothing refused made a key.
    expect(await server.db.prepare('SELECT COUNT(*) AS n FROM render_keys').first('n')).toBe(0);
  });

  test('an agent takes at most ten pictures a minute', async () => {
    for (let i = 0; i < 10; i++) await render(agent, { file, page: 'Summary' });
    expect(await refusal(agent, 'render_page', { file, page: 'Summary' })).toMatch(
      /at most 10 times a minute: try again in \d+ seconds/,
    );
  });
});

describe('without a browser', () => {
  let server: Server;
  beforeAll(async () => {
    server = await startServer({ origin: AGENT_ORIGIN });
  });
  afterAll(() => server.dispose());

  test("render_page says it isn't available, and makes no key", async () => {
    const { tokens } = await connect(server, 'sam@example.com', 'Claude');
    const agent = await mcpClient(server, tokens.access_token);
    const file = await makeFile(agent, 'Budget');
    await addPage(agent, file, 'Summary', HTML);
    expect(await refusal(agent, 'render_page', { file, page: 'Summary' })).toContain(
      "Seeing pages isn't available on this server",
    );
    // A file it may not read is still said first.
    expect(await refusal(agent, 'render_page', { file: 'nope', page: 'Summary' })).toContain(
      'There is no file',
    );
    expect(await server.db.prepare('SELECT COUNT(*) AS n FROM render_keys').first('n')).toBe(0);
  });
});
