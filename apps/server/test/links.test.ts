// Agent links: a token for one file that any MCP client sends as its bearer token, made and
// stopped by the file's owner.

import type { Client } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { agentLink, connect, mcpClient, ok, refusal } from './agents.ts';
import { AGENT_ORIGIN, post, type Server, signIn, startServer } from './worker.ts';

let server: Server;
beforeAll(async () => {
  server = await startServer({ origin: AGENT_ORIGIN });
});
afterAll(() => server.dispose());

let owner: Client;
let session: string;
let file: string;
let other: string;
beforeEach(async () => {
  await server.reset();
  const sam = await connect(server, 'sam@example.com');
  session = sam.session;
  owner = await mcpClient(server, sam.tokens.access_token);
  file = ((await ok(owner, 'create_file', { name: 'Budget' })).file as { id: string }).id;
  other = ((await ok(owner, 'create_file', { name: 'Other' })).file as { id: string }).id;
  await ok(owner, 'set_values', { file, anchor: 'A1', values: [['Rent', 1200]] });
});

function mcpPost(bearer: string): Promise<Response> {
  return server.fetch('/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${bearer}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
}

describe('making and stopping them', () => {
  test('the owner makes one: its token is given once, and only its hash is kept', async () => {
    const response = await post(
      server,
      '/api/agent-links/create',
      { file, role: 'edit', label: 'Claude' },
      { Cookie: session },
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      link: Record<string, unknown>;
      token: string;
      endpoint: string;
    };
    expect(body.token).toMatch(/^uoa_[A-Za-z0-9_-]{43}$/);
    expect(body.endpoint).toBe(`${AGENT_ORIGIN}/mcp`);
    expect(body.link).toEqual({
      id: expect.any(String),
      role: 'edit',
      label: 'Claude',
      createdAt: expect.any(Number),
      lastUsedAt: null,
    });
    const kept = await server.db
      .prepare('SELECT token_hash FROM agent_links')
      .first<string>('token_hash');
    expect(kept).toMatch(/^[0-9a-f]{64}$/);
    expect(kept).not.toContain(body.token);
    const list = await server.fetch(`/api/agent-links?file=${file}`, {
      headers: { Cookie: session },
    });
    expect(await list.json()).toEqual({ links: [body.link] });
  });

  test('only the owner may make, list or stop one; asking wrongly is refused', async () => {
    const kim = await signIn(server, 'kim@example.com');
    const asKim = await post(
      server,
      '/api/agent-links/create',
      { file, role: 'view' },
      { Cookie: kim },
    );
    expect(asKim.status).toBe(404);
    expect(
      (await server.fetch(`/api/agent-links?file=${file}`, { headers: { Cookie: kim } })).status,
    ).toBe(404);
    expect((await post(server, '/api/agent-links/create', { file, role: 'view' })).status).toBe(
      401,
    );
    const bad = await post(
      server,
      '/api/agent-links/create',
      { file, role: 'own' },
      { Cookie: session },
    );
    expect(bad.status).toBe(400);
    const { id } = await agentLink(server, session, file, 'view');
    expect((await post(server, '/api/agent-links/revoke', { id }, { Cookie: kim })).status).toBe(
      404,
    );
    expect(await server.db.prepare('SELECT COUNT(*) AS n FROM agent_links').first('n')).toBe(1);
  });

  test('stopped, its token is refused at once', async () => {
    const { id, token } = await agentLink(server, session, file, 'edit');
    expect((await mcpPost(token)).status).toBe(200);
    const revoked = await post(server, '/api/agent-links/revoke', { id }, { Cookie: session });
    expect(await revoked.json()).toEqual({ ok: true });
    expect((await mcpPost(token)).status).toBe(401);
    expect((await mcpPost(`${token}x`)).status).toBe(401);
  });

  test('a link goes with its file', async () => {
    const { token } = await agentLink(server, session, file, 'edit');
    await server.db.prepare('DELETE FROM files WHERE id = ?1').bind(file).run();
    expect((await mcpPost(token)).status).toBe(401);
  });
});

describe('an agent with a link', () => {
  test('sees only its file, and cannot make files', async () => {
    const link = await mcpClient(server, (await agentLink(server, session, file, 'edit')).token);
    expect(await ok(link, 'list_files')).toEqual({
      files: [
        {
          id: file,
          name: 'Budget',
          owner: 'sam@example.com',
          role: 'edit',
          updatedAt: expect.any(String),
        },
      ],
    });
    expect(await refusal(link, 'list_sheets', { file: other })).toContain(
      `There is no file "${other}"`,
    );
    expect(await refusal(link, 'create_file', { name: 'More' })).toBe(
      'This agent has a link to one file: it cannot make new files.',
    );
  });

  test('to edit, changes the file, credited to the link for its owner', async () => {
    const { id, token } = await agentLink(server, session, file, 'edit', 'Report bot');
    const link = await mcpClient(server, token);
    expect(await ok(link, 'set_values', { file, anchor: 'B1', values: [[1300]] })).toEqual({
      applied: 1,
      version: 2,
    });
    expect(
      await ok(owner, 'read_range', { file, range: 'A1:B1', include: ['values'] }),
    ).toMatchObject({
      values: [['Rent', 1300]],
    });
    const response = await server.fetch(`/mcp/memory/changes?file=${file}`);
    const { changes } = (await response.json()) as {
      changes: { author: unknown; count: number }[];
    };
    expect(changes.at(-1)).toMatchObject({
      author: { id: `link:${id}`, name: 'Report bot (for sam@example.com)' },
      count: 0,
    });
  });

  test('to view, reads it, and every change is refused, saying why', async () => {
    const link = await mcpClient(server, (await agentLink(server, session, file, 'view')).token);
    expect(await ok(link, 'read_range', { file, range: 'A1:B1' })).toMatchObject({
      values: [['Rent', 1200]],
    });
    expect(await ok(link, 'find', { file, text: 'rent' })).toMatchObject({
      matches: [{ cell: 'A1' }],
    });
    const message = 'This agent may only view "Budget": it cannot change it.';
    expect(await refusal(link, 'set_values', { file, anchor: 'B1', values: [[0]] })).toBe(message);
    const op = {
      type: 'clearCells',
      sheet: 'Sheet1',
      ranges: [{ startRow: 0, startCol: 0, endRow: 0, endCol: 1 }],
    };
    expect(await refusal(link, 'apply_operations', { file, operations: [op] })).toBe(message);
    expect(await ok(owner, 'read_range', { file, range: 'B1', include: ['values'] })).toMatchObject(
      {
        values: [[1200]],
      },
    );
  });

  test('works before OAuth is set up (no KV)', async () => {
    const bare = await startServer({ origin: AGENT_ORIGIN, oauth: false });
    try {
      const sam = await signIn(bare, 'sam@example.com');
      const id = crypto.randomUUID();
      const account = await bare.db.prepare('SELECT id FROM accounts').first<string>('id');
      await bare.db
        .prepare(
          "INSERT INTO files (id, owner_id, name, created_at, updated_at) VALUES (?1, ?2, 'Mine', 0, 0)",
        )
        .bind(id, account)
        .run();
      const link = await mcpClient(bare, (await agentLink(bare, sam, id, 'edit')).token);
      expect(await ok(link, 'list_files')).toMatchObject({ files: [{ id, name: 'Mine' }] });
    } finally {
      await bare.dispose();
    }
  });
});
