// Comments on a page's elements with an agent (spec/pages/data.md, PAGES-REVIEW-003), through the
// real Worker (`wrangler dev`): Claude starts a thread on an element with apply_operations, which
// the owner, with the file open, sees marked on the page at once; the owner replies, which
// read_page gives Claude; Claude replies and resolves it, and the mark goes.

import { expect, type Page, test } from '@playwright/test';

import { CLAUDE_CALLBACK, connectApp } from './oauth.ts';

test.use({ viewport: { width: 1512, height: 806 } });

/** Signs in through the dialog, with the code the test hook gives. */
async function signIn(page: Page, email: string) {
  await page.getByRole('button', { name: 'Sign in' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign in' });
  await dialog.getByRole('textbox', { name: 'Email' }).fill(email);
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/auth/start')),
    dialog.getByRole('button', { name: 'Next' }).click(),
  ]);
  const { code } = (await response.json()) as { code: string };
  const enter = page.getByRole('dialog', { name: 'Enter code' });
  await enter.getByRole('textbox', { name: /^Code sent to/ }).fill(code);
  await enter.getByRole('button', { name: 'Sign in' }).click();
  await expect(enter).toBeHidden();
}

type Thread = {
  id: string;
  element: string | null;
  resolved: boolean;
  messages: { id: string; author: string; text: string; at: string }[];
};

test('Claude comments on an element of a page, and the owner sees it, replies, and sees it resolved', async ({
  page,
  baseURL,
}) => {
  const email = `page-comments-${crypto.randomUUID().slice(0, 8)}@example.com`;
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
  await page.keyboard.type('Start\n');
  await expect(page.getByRole('status').first()).toHaveText('All changes saved');
  await page.getByRole('link', { name: 'Back to the workspace' }).click();
  await signIn(page, email);
  const backup = page.getByRole('dialog', { name: 'Back up your files' });
  await backup.getByRole('button', { name: 'Back up' }).click();
  await expect(backup).toBeHidden();
  await page.getByRole('link', { name: 'Untitled spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();

  const files = await page.request.get('/api/files');
  const { files: list } = (await files.json()) as { files: { id: string }[] };
  const file = list[0]?.id;
  const claude = await connectApp(page, baseURL, 'Claude', CLAUDE_CALLBACK);
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await claude.callTool({ name, arguments: { file, ...args } });
    expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
    const [content] = result.content as { text: string }[];
    return JSON.parse(content?.text ?? '{}') as Record<string, unknown>;
  };
  await call('write_page', {
    page: 'Report',
    html: '<h1 data-uid="title">Revenue</h1><p data-uid="body">Figures</p>',
  });
  await call('apply_operations', {
    operations: [
      {
        type: 'addComment',
        sheet: 'Report',
        row: 0,
        col: 0,
        element: 'title',
        id: 'claude-1',
        text: 'Should this say 2026?',
      },
    ],
  });

  // The owner sees it marked on the heading, and opens it from the mark.
  await page
    .getByRole('tablist', { name: 'Sheets' })
    .getByRole('tab', { name: 'Report' })
    .click({ position: { x: 24, y: 8 } });
  const shown = page.frameLocator('iframe[title="Report"]');
  const mark = shown.getByRole('button', { name: 'Comment on the heading “Revenue”', exact: true });
  await mark.click();
  const pane = page.getByRole('complementary', { name: 'Comments' });
  const thread = pane.getByRole('listitem').filter({ hasText: 'On the heading “Revenue”' });
  await expect(thread.getByRole('article')).toHaveText([/Claude.*Should this say 2026\?/]);
  await expect(thread.getByRole('textbox', { name: 'Reply' })).toBeFocused();
  await page.keyboard.type('Yes');
  await thread.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(thread.getByRole('article')).toHaveCount(2);

  // Claude reads the owner's reply, credited to the owner, and its own, credited to it.
  await expect
    .poll(
      async () =>
        ((await call('read_page', { page: 'Report' }))['comments'] as Thread[])[0]?.messages.length,
    )
    .toBe(2);
  const [read] = (await call('read_page', { page: 'Report' }))['comments'] as Thread[];
  expect(read).toMatchObject({ id: 'claude-1', element: 'title', resolved: false });
  expect(read?.messages.map((m) => m.text)).toEqual(['Should this say 2026?', 'Yes']);
  expect(read?.messages[0]?.author).toBe(`Claude (for ${email})`);
  expect(Number.isNaN(Date.parse(read?.messages[0]?.at ?? ''))).toBe(false);

  // Claude replies and resolves it: the owner sees the reply, then the thread and its mark go.
  await call('apply_operations', {
    operations: [{ type: 'replyComment', thread: 'claude-1', id: 'claude-2', text: 'Done' }],
  });
  await expect(thread.getByRole('article')).toHaveCount(3);
  await expect(thread.getByRole('article').last()).toContainText('Done');
  await call('apply_operations', {
    operations: [{ type: 'resolveThread', thread: 'claude-1', resolved: true }],
  });
  await expect(mark).toHaveCount(0);
  await expect(pane.getByText('There are no comments on this page.')).toBeVisible();
  expect((await call('read_page', { page: 'Report' }))['comments']).toMatchObject([
    { id: 'claude-1', resolved: true },
  ]);
});
