// render_page through the real Worker (`wrangler dev`, decision 0024, spec/pages/data.md,
// PAGES-RENDER-001 and 002): Claude, signed in for a person, writes a page with a mistake in its
// script and a request to a site the workbook does not allow, and asks to see it. The Worker opens
// the app's render view in its browser (wrangler's own Chrome for the `browser` binding, as
// Browser Rendering is run locally), and gives back a PNG of the page, as wide as asked and as tall
// as the page, with what went wrong.

import { expect, type Page, test } from '@playwright/test';

import { CLAUDE_CALLBACK, connectApp } from './oauth.ts';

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

/** A PNG's size, from its header. */
function sizeOf(png: Buffer): { width: number; height: number } {
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

const HTML = `<!doctype html>
<html><body style="margin:0;font-family:sans-serif">
<h1>Revenue <span id="revenue"></span></h1>
<div style="height:1600px;background:#cde">Tall</div>
<script>
  usual.getCell('Sheet1!B1').then((cell) => {
    document.getElementById('revenue').textContent = cell.display;
  });
  fetch('https://blocked.example.com/data').catch(() => {});
  throw new Error('A deliberate mistake');
</script>
</body></html>`;

type Content = { type: string; text?: string; data?: string; mimeType?: string };

test('render_page gives a picture of the page as tall as it is, and what went wrong', async ({
  page,
  baseURL,
}) => {
  // A browser started for the first time takes a while.
  test.setTimeout(120_000);
  await page.goto('/');
  await signIn(page, `render-${crypto.randomUUID().slice(0, 8)}@example.com`);
  const claude = await connectApp(page, baseURL, 'Claude', CLAUDE_CALLBACK);
  const made = await claude.callTool({ name: 'create_file', arguments: { name: 'Report' } });
  const { file } = JSON.parse((made.content as Content[])[0]?.text ?? '') as {
    file: { id: string };
  };
  await claude.callTool({
    name: 'set_values',
    arguments: { file: file.id, anchor: 'Sheet1!A1', values: [['Revenue', 1200]] },
  });
  const wrote = await claude.callTool({
    name: 'write_page',
    arguments: { file: file.id, page: 'Summary', html: HTML },
  });
  expect(wrote.isError).toBeFalsy();

  const seen = await claude.callTool({
    name: 'render_page',
    arguments: { file: file.id, page: 'Summary', width: 640 },
  });
  const content = seen.content as Content[];
  expect(seen.isError, content.map((c) => c.text).join('')).toBeFalsy();
  const [image, text] = content;
  expect(image).toMatchObject({ type: 'image', mimeType: 'image/png' });
  const report = JSON.parse(text?.text ?? '') as {
    width: number;
    height: number;
    errors: { source: string; message: string; url?: string }[];
    timedOut: boolean;
  };
  expect(report.width).toBe(640);
  expect(report.timedOut).toBe(false);
  // The heading, and the tall box under it.
  expect(report.height).toBeGreaterThan(1600);
  expect(report.height).toBeLessThan(1800);
  const png = Buffer.from(image?.data ?? '', 'base64');
  // To look at, in the report.
  await test.info().attach('render_page.png', { body: png, contentType: 'image/png' });
  expect(sizeOf(png)).toEqual({
    width: 640,
    height: report.height,
  });
  expect(report.errors).toContainEqual({ source: 'script', message: 'A deliberate mistake' });
  expect(report.errors).toContainEqual({
    source: 'policy',
    url: 'https://blocked.example.com/data',
    message: expect.stringContaining('connect-src'),
  });
  expect(report.errors).toHaveLength(2);
});
