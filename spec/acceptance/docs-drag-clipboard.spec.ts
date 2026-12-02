import { expect, type Locator, type Page, test } from '@playwright/test';
import { addDocument, newDocument, paragraphs, text } from './doc-fixtures.ts';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });
test.beforeEach(async ({ page }) => newDocument(page));

async function point(paragraph: Locator, offset: number) {
  return paragraph.evaluate((p, n) => {
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const length = node.textContent?.length ?? 0;
      if (!length) continue;
      if (n <= length) {
        const r = new Range();
        r.setStart(node, Math.min(n, length - 1));
        r.setEnd(node, Math.min(n + 1, length));
        const b = r.getBoundingClientRect();
        return { x: n === length ? b.right - 0.1 : b.left + 0.1, y: b.y + b.height / 2 };
      }
      n -= length;
    }
    throw Error('No character at this offset');
  }, offset);
}
type Point = { x: number; y: number };
async function drag(page: Page, from: Point, to: Point, count = 1) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ clickCount: count });
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up({ clickCount: count });
}
const selected = (page: Page) => page.evaluate(() => getSelection()?.toString());
async function paste(page: Page, html: string, plain = '') {
  await text(page).evaluate(
    (el, [rich, raw]) => {
      const data = new DataTransfer();
      data.setData('text/html', rich!);
      data.setData('text/plain', raw!);
      el.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
      );
    },
    [html, plain],
  );
}

test('[DOCS-DRAG-001] move and copy highlighted text by mouse', async ({ page }) => {
  await page.keyboard.insertText('alpha beta gamma');
  const p = paragraphs(page).first();
  await drag(page, await point(p, 6), await point(p, 10));
  await expect.poll(() => selected(page)).toBe('beta');
  await drag(page, await point(p, 8), await point(p, 16));
  await expect(p).toHaveText('alpha  gammabeta');
  await drag(page, await point(p, 12), await point(p, 16));
  await page.keyboard.down('Alt');
  await drag(page, await point(p, 14), await point(p, 0));
  await page.keyboard.up('Alt');
  await expect(p).toHaveText('betaalpha  gammabeta');
});

const imageHtml =
  '<img alt="sample" src="data:image/svg+xml;base64,' +
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="20"/>').toString(
    'base64',
  ) +
  '">';
test('[DOCS-DRAG-002] move and copy a picture between paragraphs', async ({ page }) => {
  await paste(page, imageHtml);
  await expect(text(page).getByRole('img')).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('target');
  const img = text(page).getByRole('img').first();
  async function center() {
    const b = (await img.boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }
  await img.click();
  await drag(page, await center(), await point(paragraphs(page).last(), 3));
  await expect(paragraphs(page).last().getByRole('img')).toHaveCount(1);
  await page.keyboard.down('Alt');
  await drag(page, await center(), await point(paragraphs(page).last(), 6));
  await page.keyboard.up('Alt');
  await expect(text(page).getByRole('img')).toHaveCount(2);
});

test('[DOCS-DRAG-003] external text drops at the pointer', async ({ page }) => {
  await page.keyboard.insertText('beforeafter');
  const pos = await point(paragraphs(page).first(), 6);
  await text(page).evaluate((el, { x, y }) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/plain', ' middle ');
    el.dispatchEvent(
      new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        dataTransfer,
      }),
    );
  }, pos);
  await expect(paragraphs(page)).toHaveText(['before middle after']);
});

test('[DOCS-DRAG-004] word extension, sentence and margin selection', async ({ page }) => {
  await page.keyboard.insertText('One two three. Four five.');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Next');
  const p = paragraphs(page).first();
  const word = await point(p, 5);
  await page.mouse.click(word.x, word.y);
  await drag(page, word, await point(p, 9), 2);
  await expect.poll(() => selected(page)).toBe('two three');
  await page.keyboard.down('ControlOrMeta');
  await page.mouse.click(word.x, word.y);
  await page.keyboard.up('ControlOrMeta');
  await expect.poll(async () => (await selected(page))?.trim()).toBe('One two three.');
  const left = (await point(p, 0)).x - 20;
  await page.mouse.click(left, word.y, { clickCount: 2 });
  await expect.poll(() => selected(page)).toBe('One two three. Four five.');
  await page.mouse.click(left, word.y, { clickCount: 3 });
  await expect.poll(() => selected(page)).toContain('Next');
});

test('[DOCS-DRAG-005] sheet cells and cut passage retain table structure across documents', async ({
  page,
}) => {
  await page.keyboard.insertText('before');
  await paste(
    page,
    '<table><tr><td>Red</td><td>42</td></tr><tr><td>Blue</td><td>73</td></tr></table>',
    'Red\t42\nBlue\t73',
  );
  const cells = text(page).getByRole('cell');
  await expect(cells).toHaveText(['Red', '42', 'Blue', '73']);
  await paragraphs(page).last().click();
  await page.keyboard.insertText('after');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+x');
  await expect(cells).toHaveCount(0);
  await addDocument(page);
  await page.keyboard.press('ControlOrMeta+v');
  await expect(cells).toHaveText(['Red', '42', 'Blue', '73']);
  await cells.first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete Table' }).click();
  await expect(cells).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(cells).toHaveCount(4);
});

test('[DOCS-DRAG-006] captions, embedded image and hyperlink paste together', async ({ page }) => {
  await paste(
    page,
    '<p>Before' +
      imageHtml +
      '<a href="https://example.com" style="color:red;font-size:20pt">After</a></p>',
  );
  const p = paragraphs(page).first();
  await expect(p).toHaveText('BeforeAfter');
  await expect(p.getByRole('img')).toBeVisible();
  await expect(p.getByText('After', { exact: true })).toHaveCSS('font-size', '26.6667px');
  await page.keyboard.press('ControlOrMeta+Alt+v');
  await expect(page.getByRole('dialog', { name: 'Paste Special' })).toBeVisible();
});

test('[DOCS-DRAG-007] undo and redo a paste over a backward selection', async ({ page }) => {
  await page.keyboard.insertText('alpha beta gamma');
  const p = paragraphs(page).first();
  await drag(page, await point(p, 10), await point(p, 6));
  await paste(page, '', 'one\ntwo');
  await expect(paragraphs(page)).toHaveText(['alpha one', 'two gamma']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => selected(page)).toBe('beta');
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorOffset)).toBe(10);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await page.keyboard.insertText('!');
  await expect(paragraphs(page)).toHaveText(['alpha one', 'two! gamma']);
});

test('[DOCS-DRAG-008] right-click copy and cut act on the highlight', async ({ page }) => {
  await page.keyboard.insertText('alpha beta gamma');
  const p = paragraphs(page).first();
  await drag(page, await point(p, 6), await point(p, 10));
  const pos = await point(p, 8);
  await page.mouse.click(pos.x, pos.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Cut', exact: true }).click();
  await expect(p).toHaveText('alpha  gamma');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('beta');
});

for (const [name, key] of [
  ['Header, page 1', ''],
  ['Footer, page 1', ''],
  ['Footnote 1', 'f'],
  ['Endnote 1', 'd'],
] as const) {
  test('[DOCS-DRAG-001] dragging within ' + name, async ({ page }) => {
    if (key) await page.keyboard.press('ControlOrMeta+Alt+' + key);
    else await page.getByRole('group', { name, exact: true }).dblclick();
    const p = page.getByRole('textbox', { name, exact: true }).getByRole('paragraph').first();
    await page.keyboard.insertText('move here');
    await expect(p).toHaveText('move here');
    await drag(page, await point(p, 0), await point(p, 4));
    await expect.poll(() => selected(page)).toBe('move');
    await drag(page, await point(p, 2), await point(p, 9));
    await expect(p).toHaveText(' heremove');
  });
}

test('[DOCS-DRAG-002] the corner handle moves and copies the whole table', async ({ page }) => {
  await page.keyboard.insertText('Before');
  await page.getByRole('tab', { name: 'Insert', exact: true }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.getByRole('gridcell', { name: '1 x 1 Table', exact: true }).click();
  await page.keyboard.insertText('cell');
  await paragraphs(page).last().click();
  await page.keyboard.insertText('After');
  const tbl = text(page).getByRole('table').first();
  async function handle() {
    await tbl.hover();
    const b = (await tbl.getByRole('button', { name: 'Select table', exact: true }).boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }
  await drag(page, await handle(), await point(paragraphs(page).first(), 0));
  await expect(paragraphs(page).first()).toHaveText('cell');
  await page.keyboard.down('Alt');
  await drag(page, await handle(), await point(paragraphs(page).last(), 5));
  await page.keyboard.up('Alt');
  await expect(text(page).getByRole('cell')).toHaveText(['cell', 'cell']);
});
