// An agent on the real Worker (`wrangler dev`, a fresh local D1, workbooks in memory): the MCP
// SDK's client connects to /mcp as Claude would, is sent to sign in, and the person signs in with
// their code and allows it in the browser; the agent then works on a workbook, and the person
// stops it from Connected agents in the account menu. And an agent with an agent link.

import {
  Client,
  type OAuthClientInformationMixed,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type OAuthTokens,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { expect, type Page, test } from '@playwright/test';

/** Where the agent's sign-in comes back: the browser's request there is caught, not served. */
const REDIRECT = 'http://127.0.0.1:43219/callback';

/** What an MCP client keeps: its registration, its tokens, the PKCE verifier. */
class Agent implements OAuthClientProvider {
  information: OAuthClientInformationMixed | undefined;
  saved: OAuthTokens | undefined;
  verifier = '';
  authorization: URL | undefined;

  get redirectUrl() {
    return REDIRECT;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Test agent',
      redirect_uris: [REDIRECT],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  clientInformation() {
    return this.information;
  }

  saveClientInformation(information: OAuthClientInformationMixed) {
    this.information = information;
  }

  tokens() {
    return this.saved;
  }

  saveTokens(tokens: OAuthTokens) {
    this.saved = tokens;
  }

  redirectToAuthorization(url: URL) {
    this.authorization = url;
  }

  saveCodeVerifier(verifier: string) {
    this.verifier = verifier;
  }

  codeVerifier() {
    return this.verifier;
  }
}

function text(result: Awaited<ReturnType<Client['callTool']>>): string {
  return (result.content as { text: string }[]).map((part) => part.text).join('');
}

async function json(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError, text(result)).toBeFalsy();
  return JSON.parse(text(result)) as Record<string, unknown>;
}

/** Signs in on the page shown, with the code the test hook gives back. */
async function signIn(page: Page, email: string) {
  await page.getByRole('textbox', { name: 'Email' }).fill(email);
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/auth/start')),
    page.getByRole('button', { name: 'Next' }).click(),
  ]);
  const { code } = (await response.json()) as { code: string };
  await page.getByRole('textbox', { name: `Code sent to ${email}` }).fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('an agent signs in for a person, works on a workbook, and is stopped by them', async ({
  page,
  baseURL,
}) => {
  const endpoint = new URL('/mcp', baseURL);
  const agent = new Agent();

  // Not signed in: the client registers itself and is sent to the authorization page.
  const first = new Client({ name: 'test-agent', version: '1.0.0' });
  await expect(
    first.connect(new StreamableHTTPClientTransport(endpoint, { authProvider: agent })),
  ).rejects.toThrow();
  expect(agent.authorization?.pathname).toBe('/authorize');

  // The person signs in there with their code, and allows it.
  await page.route(`${REDIRECT}**`, (route) => route.fulfill({ body: 'Connected.' }));
  await page.goto(agent.authorization?.toString() ?? '');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText('Sign in to let Test agent work on your workbooks.')).toBeVisible();
  await signIn(page, 'sam@example.com');
  await expect(
    page.getByRole('heading', { name: 'Test agent wants to view and edit your workbooks' }),
  ).toBeVisible();
  await expect(page.getByText('Signed in as sam@example.com.')).toBeVisible();
  const [back] = await Promise.all([
    page.waitForRequest((request) => request.url().startsWith(REDIRECT)),
    page.getByRole('button', { name: 'Allow' }).click(),
  ]);
  // The code, its state, and the issuer (RFC 9207), which the client checks.
  const callback = new URL(back.url()).searchParams;
  expect(callback.get('code')).toMatch(/.+/);
  expect(callback.get('iss')).toBe(new URL(baseURL ?? '').origin);
  await new StreamableHTTPClientTransport(endpoint, { authProvider: agent }).finishAuth(callback);

  // Signed in, it works on a workbook of the person's.
  const client = new Client({ name: 'test-agent', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(endpoint, { authProvider: agent }));
  const { file } = (await json(client, 'create_file', { name: 'Budget' })) as {
    file: { id: string };
  };
  await json(client, 'set_values', {
    file: file.id,
    anchor: 'A1',
    values: [
      ['Rent', 1200],
      ['Food', 300],
      ['Total', '=SUM(B1:B2)'],
    ],
  });
  expect(await json(client, 'read_range', { file: file.id, range: 'A3:B3' })).toEqual({
    sheet: 'Sheet1',
    range: 'A3:B3',
    values: [['Total', 1500]],
    formulas: [[null, '=SUM(B1:B2)']],
  });
  const refused = await client.callTool({
    name: 'apply_operations',
    arguments: { file: file.id, operations: [{ type: 'removeSheet', sheet: 'Sheet1' }] },
  });
  expect(refused.isError).toBe(true);
  expect(text(refused)).toMatch(/^The change was refused, and nothing was changed: /);

  // An agent link the owner makes works in any client, as its bearer token; to view, it only reads.
  const made = await page.request.post('/api/agent-links/create', {
    data: { file: file.id, role: 'view', label: 'Reader' },
  });
  const { token } = (await made.json()) as { token: string };
  const reader = new Client({ name: 'reader', version: '1.0.0' });
  await reader.connect(
    new StreamableHTTPClientTransport(endpoint, { authProvider: { token: async () => token } }),
  );
  expect(await json(reader, 'list_files')).toMatchObject({
    files: [{ id: file.id, role: 'view' }],
  });
  const write = await reader.callTool({
    name: 'set_values',
    arguments: { file: file.id, anchor: 'B1', values: [[0]] },
  });
  expect(text(write)).toBe('This agent may only view "Budget": it cannot change it.');

  // The person stops it, from the account menu.
  await page.goto('/');
  await page.getByRole('button', { name: 'Account manager for sam@example.com' }).click();
  await page
    .getByRole('menu', { name: 'Account' })
    .getByRole('menuitem', { name: 'Connected agents' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Connected agents' });
  const list = dialog.getByRole('list', { name: 'Connected agents' });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list.getByRole('listitem')).toContainText('Test agent');
  await dialog.getByRole('button', { name: 'Revoke Test agent' }).click();
  await expect(dialog.getByText('No agents are connected.')).toBeVisible();
  await expect(json(client, 'list_files')).rejects.toThrow();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('Deny sends the agent back with nothing', async ({ page, baseURL }) => {
  const agent = new Agent();
  const client = new Client({ name: 'test-agent', version: '1.0.0' });
  await expect(
    client.connect(
      new StreamableHTTPClientTransport(new URL('/mcp', baseURL), { authProvider: agent }),
    ),
  ).rejects.toThrow();
  await page.route(`${REDIRECT}**`, (route) => route.fulfill({ body: 'Not connected.' }));
  await page.goto(agent.authorization?.toString() ?? '');
  await signIn(page, 'kim@example.com');
  const [back] = await Promise.all([
    page.waitForRequest((request) => request.url().startsWith(REDIRECT)),
    page.getByRole('button', { name: 'Deny' }).click(),
  ]);
  const query = new URL(back.url()).searchParams;
  expect(query.get('error')).toBe('access_denied');
  expect(query.get('code')).toBeNull();
});
