// The render view (decision 0024, spec/pages/data.md, PAGES-RENDER-001): the page alone, as
// render_page's browser opens it at `#/render/<key>`, from the workbook the server's API gives for
// the key (stood in for here: the server's own tests check the key, and
// apps/server/e2e/render.spec.ts the whole of it), and what it tells the server in
// `window.usualRender`: the page's height, what went wrong, and whether it settled.

import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';
import { loadCoreSync, type Op, Workbook } from '@usual-office/core';
import type { RenderSignal } from '@usual-office/core/render';

loadCoreSync(
  readFileSync(new URL('../../../packages/core/wasm/usual_wasm_bg.wasm', import.meta.url)),
);

const PAGE = 'page-1';

/** A workbook with Revenue 1200 in Sheet1 and a page of `html` reading it, as the API gives it. */
function workbookWith(html: string, more: Op[] = []): string {
  using workbook = Workbook.create();
  const sheet = workbook.sheets()[0]?.id ?? '';
  workbook.apply({ type: 'setCell', sheet, row: 0, col: 1, input: '1200' });
  workbook.apply({ type: 'addTab', id: PAGE, name: 'Summary', kind: 'html' });
  workbook.apply({
    type: 'setPage',
    sheet: PAGE,
    html,
    bindings: [
      {
        name: 'revenue',
        source: { sheet, range: { startRow: 0, startCol: 1, endRow: 0, endCol: 1 } },
      },
    ],
  });
  for (const op of more) workbook.apply(op);
  return workbook.toJson();
}

/** What GET /api/render/<key> answers, for this key only. */
async function serve(page: Page, key: string, file: string) {
  await page.route('**/api/render/*', (route) =>
    route.request().url().endsWith(`/api/render/${key}`)
      ? route.fulfill({ json: { page: PAGE, version: 3, file } })
      : route.fulfill({ status: 404, json: { error: 'not_found' } }),
  );
}

function signalOf(page: Page): Promise<RenderSignal> {
  return page
    .waitForFunction(() => window.usualRender)
    .then((handle) => handle.jsonValue() as Promise<RenderSignal>);
}

const BROKEN = `<!doctype html>
<html><body style="margin:0">
<h1>Revenue <span data-bind="revenue"></span></h1>
<div style="height:2400px;background:linear-gradient(#fff,#cde)">Tall</div>
<script>
  fetch('https://blocked.example.com/data').catch(() => {});
  throw new Error('A deliberate mistake');
</script>
</body></html>`;

test('shows the page alone, and says how tall it is and what went wrong once it settled', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await serve(page, 'key-1', workbookWith(BROKEN));
  await page.goto('/#/render/key-1');

  const shown = page.getByRole('main', { name: 'Page Summary' });
  await expect(shown).toBeVisible();
  const frame = page.frameLocator('iframe[title="Summary"]');
  await expect(frame.getByRole('heading')).toHaveText('Revenue 1200');
  // Nothing of the editor: no ribbon, tabs, bars or buttons.
  await expect(page.getByRole('tablist')).toHaveCount(0);
  await expect(page.getByRole('toolbar')).toHaveCount(0);
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveCount(0);
  const box = await page.locator('iframe[title="Summary"]').boundingBox();
  expect(box).toEqual({ x: 0, y: 0, width: 1024, height: 800 });

  const signal = await signalOf(page);
  expect(signal.timedOut).toBe(false);
  expect(signal.failed).toBeUndefined();
  // The heading, and the tall box under it.
  expect(signal.height).toBeGreaterThanOrEqual(2400);
  expect(signal.height).toBeLessThan(2600);
  expect(signal.errors).toContainEqual({
    source: 'script',
    message: 'A deliberate mistake',
  });
  expect(signal.errors).toContainEqual({
    source: 'policy',
    url: 'https://blocked.example.com/data',
    message: expect.stringContaining('connect-src'),
  });
  // The refused request is said once, as refused, not again as a fetch that failed.
  expect(signal.errors.filter((e) => e.url === 'https://blocked.example.com/data')).toHaveLength(1);
  expect(signal.errors).toHaveLength(2);
});

test('says what failed to load, and a fetch a site answered with an error', async ({ page }) => {
  await serve(
    page,
    'key-2',
    workbookWith(
      `<p>Hello</p>
<img alt="Logo" src="https://cdn.example.com/missing.png">
<script>
  usual.reportError('Reported by the page');
  fetch('https://cdn.example.com/data.json');
</script>`,
      [{ type: 'allowDomain', domain: 'cdn.example.com' }],
    ),
  );
  await page.route('https://cdn.example.com/**', (route) =>
    route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: 'No' }),
  );
  await page.goto('/#/render/key-2');
  const signal = await signalOf(page);
  expect(signal.timedOut).toBe(false);
  expect(signal.height).toBe(await page.evaluate(() => window.innerHeight));
  expect(signal.errors).toEqual(
    expect.arrayContaining([
      { source: 'script', message: 'Reported by the page' },
      {
        source: 'load',
        url: 'https://cdn.example.com/missing.png',
        message: 'Could not load <img> https://cdn.example.com/missing.png',
      },
      {
        source: 'network',
        url: 'https://cdn.example.com/data.json',
        message: 'HTTP 404 from https://cdn.example.com/data.json',
      },
    ]),
  );
  expect(signal.errors).toHaveLength(3);
});

test('stops waiting after 15 seconds, and says so', async ({ page }) => {
  await page.clock.install();
  await serve(
    page,
    'key-3',
    workbookWith(`<p>Waiting</p><script>fetch('https://api.example.com/slow');</script>`, [
      { type: 'allowDomain', domain: 'api.example.com' },
    ]),
  );
  // Never answered: the page never settles.
  const asked = new Promise<void>((resolve) => {
    void page.route('https://api.example.com/**', () => resolve());
  });
  await page.goto('/#/render/key-3');
  await expect(page.frameLocator('iframe[title="Summary"]').getByText('Waiting')).toBeVisible();
  await asked;
  expect(await page.evaluate(() => window.usualRender)).toBeUndefined();
  await page.clock.fastForward(15_000);
  const signal = await signalOf(page);
  expect(signal.timedOut).toBe(true);
  expect(signal.errors).toEqual([]);
});

test('a key that is none, or past its minute, says so', async ({ page }) => {
  await serve(page, 'key-4', workbookWith('<p>Hi</p>'));
  await page.goto('/#/render/old-key');
  await expect(page.getByRole('alert')).toHaveText(
    'The address is not one, or its minute is over.',
  );
  const signal = await signalOf(page);
  expect(signal.failed).toBe('The address is not one, or its minute is over.');
});
