import { inflateSync } from 'node:zlib';

import { expect, type Locator, type Page, test } from '@playwright/test';

async function newSpreadsheet(page: Page) {
  await page.setViewportSize({ width: 1400, height: 820 });
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
}

function cell(page: Page, address: string) {
  return page.getByRole('gridcell', { name: address, exact: true });
}

function tool(page: Page, name: string) {
  return page.getByRole('toolbar', { name: 'Formatting' }).getByRole('button', {
    name,
    exact: true,
  });
}

function menu(page: Page, name: string) {
  return page.getByRole('menu', { name, exact: true });
}

const nameBox = (page: Page) => page.getByRole('textbox', { name: 'Name box', exact: true });

async function saved(page: Page) {
  await expect(page.getByRole('status')).toHaveText('All changes saved');
}

async function reload(page: Page) {
  await saved(page);
  await page.reload();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
}

async function select(page: Page, range: string, selected = range) {
  await nameBox(page).fill(range);
  await nameBox(page).press('Enter');
  await expect(nameBox(page)).toHaveValue(selected);
}

async function type(page: Page, at: string, text: string) {
  await select(page, at);
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(cell(page, at)).toHaveText(text);
}

async function undo(page: Page) {
  await tool(page, 'Undo').click();
}

/** The element showing a cell's text. */
function label(target: Locator) {
  return target.locator('span').first();
}

/** The icon a toolbar button shows, by the name of its symbol. */
async function iconOf(button: Locator) {
  return button.locator('use').first().getAttribute('href');
}

async function box(target: Locator) {
  const found = await target.boundingBox();
  if (found === null) throw new Error('Not shown');
  return found;
}

/** The colour of one pixel of the page, as `#rrggbb`. */
async function pixel(page: Page, x: number, y: number) {
  const png = await page.screenshot({
    clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 },
  });
  let at = 8;
  let channels = 3;
  const data: Buffer[] = [];
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const kind = png.toString('ascii', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (kind === 'IHDR') channels = body[9] === 6 ? 4 : 3;
    if (kind === 'IDAT') data.push(body);
    at += 12 + length;
  }
  // One pixel in one row: every filter leaves it as it is.
  const raw = inflateSync(Buffer.concat(data));
  return `#${[...raw.subarray(1, 1 + Math.min(3, channels))].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

test('horizontal align: the menu, its shortcuts, undo and reload', async ({ page }) => {
  await newSpreadsheet(page);
  await type(page, 'A1', 'Hi');
  await select(page, 'A1');
  const button = tool(page, 'Horizontal align');
  expect(await iconOf(button)).toContain('#align-left');
  await button.click();
  const align = menu(page, 'Horizontal align');
  await expect(align.getByRole('menuitemradio', { name: 'Left' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await align.getByRole('menuitemradio', { name: 'Center' }).click();
  await expect(align).toBeHidden();
  await expect(label(cell(page, 'A1'))).toHaveCSS('text-align', 'center');
  expect(await iconOf(button)).toContain('#align-center');
  await button.click();
  await expect(align.getByRole('menuitemradio', { name: 'Center' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(align.getByRole('menuitemradio', { name: 'Left' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  // The menu has the keyboard once open: Escape closes it.
  await expect(align.getByRole('menuitemradio', { name: 'Center' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(align).toBeHidden();

  await page.keyboard.press('ControlOrMeta+Shift+R');
  await expect(label(cell(page, 'A1'))).toHaveCSS('text-align', 'right');
  await page.keyboard.press('ControlOrMeta+Shift+L');
  await expect(label(cell(page, 'A1'))).toHaveCSS('text-align', 'left');
  await page.keyboard.press('ControlOrMeta+Shift+E');
  await expect(label(cell(page, 'A1'))).toHaveCSS('text-align', 'center');
  await page.keyboard.press('ControlOrMeta+Shift+R');
  await undo(page);
  await expect(label(cell(page, 'A1'))).toHaveCSS('text-align', 'center');

  await reload(page);
  await expect(label(cell(page, 'A1'))).toHaveCSS('text-align', 'center');
  expect(await iconOf(tool(page, 'Horizontal align'))).toContain('#align-center');
});

test('vertical align and wrapping: wrapped text shows on several lines', async ({ page }) => {
  await newSpreadsheet(page);
  await type(page, 'B2', 'A long line of text that wraps in its cell');
  await select(page, 'B2');
  const b2 = cell(page, 'B2');
  expect((await box(b2)).height).toBe(21);

  await tool(page, 'Text wrapping').click();
  await menu(page, 'Text wrapping').getByRole('menuitemradio', { name: 'Wrap' }).click();
  // The row grows to fit the lines, as in Sheets.
  await expect.poll(async () => (await box(b2)).height).toBeGreaterThan(50);
  const lines = await box(label(b2));
  expect(lines.height).toBeGreaterThan(45);
  expect(lines.width).toBeLessThanOrEqual(100);
  expect((await box(cell(page, 'A2'))).height).toBe((await box(b2)).height);
  expect(await iconOf(tool(page, 'Text wrapping'))).toContain('#wrap');

  await tool(page, 'Vertical align').click();
  const vertical = menu(page, 'Vertical align');
  await expect(vertical.getByRole('menuitemradio', { name: 'Bottom' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await vertical.getByRole('menuitemradio', { name: 'Top' }).click();
  await expect.poll(async () => (await box(label(b2))).y - (await box(b2)).y).toBeLessThan(2);
  expect(await iconOf(tool(page, 'Vertical align'))).toContain('#vtop');

  await tool(page, 'Text wrapping').click();
  await menu(page, 'Text wrapping').getByRole('menuitemradio', { name: 'Clip' }).click();
  await expect.poll(async () => (await box(b2)).height).toBe(21);
  await expect(label(b2)).toHaveCSS('white-space', 'nowrap');

  await undo(page);
  await expect.poll(async () => (await box(b2)).height).toBeGreaterThan(50);
  await reload(page);
  await expect.poll(async () => (await box(cell(page, 'B2'))).height).toBeGreaterThan(50);
  const after = cell(page, 'B2');
  await expect.poll(async () => (await box(label(after))).y - (await box(after)).y).toBeLessThan(2);
});

test('text rotation: the choices and a custom angle', async ({ page }) => {
  await newSpreadsheet(page);
  await type(page, 'A1', 'Rotated');
  await select(page, 'A1');
  const rotation = tool(page, 'Text rotation');
  const choices = menu(page, 'Text rotation');
  const a1 = cell(page, 'A1');
  const turned = () => label(a1).evaluate((el) => new DOMMatrix(getComputedStyle(el).transform));

  await rotation.click();
  await expect(choices.getByRole('menuitemradio', { name: 'None' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  for (const name of ['Tilt up', 'Tilt down', 'Stack vertically', 'Rotate up', 'Rotate down'])
    await expect(choices.getByRole('menuitemradio', { name })).toBeVisible();
  await choices.getByRole('menuitemradio', { name: 'Rotate up' }).click();
  // Turned a quarter anticlockwise: its text reads upwards, and the row grows to hold it.
  await expect.poll(async () => Math.round((await turned()).b)).toBe(-1);
  await expect.poll(async () => (await box(a1)).height).toBeGreaterThan(50);
  const upright = await box(label(a1));
  expect(upright.height).toBeGreaterThan(upright.width);

  await rotation.click();
  await expect(choices.getByRole('menuitemradio', { name: 'Rotate up' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await choices.getByRole('spinbutton', { name: 'Custom angle' }).fill('30');
  await choices.getByRole('spinbutton', { name: 'Custom angle' }).press('Enter');
  await expect(choices).toBeHidden();
  await expect.poll(async () => (await turned()).b).toBeCloseTo(-0.5, 2);

  await rotation.click();
  await expect(choices.getByRole('spinbutton', { name: 'Custom angle' })).toHaveValue('30');
  await choices.getByRole('menuitemradio', { name: 'Stack vertically' }).click();
  await expect(label(a1)).toHaveCSS('writing-mode', 'vertical-rl');

  await rotation.click();
  await choices.getByRole('menuitemradio', { name: 'None' }).click();
  await expect(label(a1)).toHaveCSS('transform', 'none');
  await expect(label(a1)).toHaveCSS('writing-mode', 'horizontal-tb');
  await expect.poll(async () => (await box(a1)).height).toBe(21);

  await undo(page);
  await expect(label(a1)).toHaveCSS('writing-mode', 'vertical-rl');
  await undo(page);
  await reload(page);
  await expect.poll(async () => (await turned()).b).toBeCloseTo(-0.5, 2);
});

test('borders: each choice, colour and style, drawn on the right lines', async ({ page }) => {
  await newSpreadsheet(page);
  await select(page, 'B2:C3');
  const borders = page.getByRole('dialog', { name: 'Borders' });
  await tool(page, 'Borders').click();
  for (const name of [
    'All borders',
    'Inner borders',
    'Horizontal borders',
    'Vertical borders',
    'Outer borders',
    'Left border',
    'Top border',
    'Right border',
    'Bottom border',
    'Clear borders',
    'Border color',
    'Border style',
  ])
    await expect(borders.getByRole('button', { name, exact: true })).toBeVisible();
  await borders.getByRole('button', { name: 'All borders' }).click();

  const b2 = await box(cell(page, 'B2'));
  const c3 = await box(cell(page, 'C3'));
  const midX = b2.x + b2.width / 2;
  const midY = b2.y + b2.height / 2;
  // The lines above B2, left of B2, between B2 and B3, between B2 and C2, and right of C3.
  // (The selection is drawn over the lines on its inner side.)
  const top = () => pixel(page, midX, b2.y - 1);
  const left = () => pixel(page, b2.x - 1, midY);
  const inner = () => pixel(page, midX, b2.y + b2.height - 1);
  const between = () => pixel(page, b2.x + b2.width - 1, midY);
  const outside = () => pixel(page, midX, b2.y - 3);
  await expect.poll(top).toBe('#000000');
  await expect.poll(left).toBe('#000000');
  await expect.poll(inner).toBe('#000000');
  await expect.poll(between).toBe('#000000');
  expect(await outside()).toBe('#ffffff');
  expect(await pixel(page, c3.x + c3.width + 20, c3.y + 10)).toBe('#ffffff');

  // A colour and a style apply to the borders chosen next.
  await borders.getByRole('button', { name: 'Border color' }).click();
  await page
    .getByRole('dialog', { name: 'Border color' })
    .getByRole('button', { name: '#ff0000' })
    .click();
  await borders.getByRole('button', { name: 'Border style' }).click();
  await menu(page, 'Border style').getByRole('menuitemradio', { name: 'Thick' }).click();
  await expect(borders).toBeVisible();
  expect(await top()).toBe('#000000');
  await borders.getByRole('button', { name: 'Outer borders' }).click();
  await expect.poll(top).toBe('#ff0000');
  expect(await pixel(page, midX, b2.y - 2)).toBe('#ff0000');
  expect(await pixel(page, b2.x - 2, midY)).toBe('#ff0000');
  expect(await left()).toBe('#ff0000');
  expect(await inner()).toBe('#000000');
  // Chosen again with the same pen, they come off.
  await borders.getByRole('button', { name: 'Outer borders' }).click();
  await expect.poll(top).not.toBe('#ff0000');
  await borders.getByRole('button', { name: 'Clear borders' }).click();
  await expect.poll(inner).not.toBe('#000000');
  await page.keyboard.press('Escape');
  await expect(borders).toBeHidden();

  await undo(page);
  await expect.poll(inner).toBe('#000000');
  await undo(page);
  await expect.poll(top).toBe('#ff0000');

  await reload(page);
  await expect.poll(top).toBe('#ff0000');
  await expect.poll(inner).toBe('#000000');

  // Lines inside a merged cell are not drawn.
  await select(page, 'B2:C3');
  await tool(page, 'Merge cells').click();
  await expect(cell(page, 'C3')).toHaveCount(0);
  await select(page, 'H20');
  await expect.poll(inner).toBe('#ffffff');
  await expect.poll(between).toBe('#ffffff');
  expect(await top()).toBe('#ff0000');
});

test('dashed, dotted and double borders, and borders across the viewport', async ({ page }) => {
  await newSpreadsheet(page);
  await select(page, 'B2');
  await tool(page, 'Borders').click();
  const borders = page.getByRole('dialog', { name: 'Borders' });
  await borders.getByRole('button', { name: 'Border style' }).click();
  await menu(page, 'Border style').getByRole('menuitemradio', { name: 'Double' }).click();
  await borders.getByRole('button', { name: 'Bottom border' }).click();
  await page.keyboard.press('Escape');
  // Away from the selection, which is drawn over the lines on its inner side.
  await select(page, 'H20');
  const b2 = await box(cell(page, 'B2'));
  const y = b2.y + b2.height - 1;
  await expect.poll(() => pixel(page, b2.x + 50, y - 1)).toBe('#000000');
  expect(await pixel(page, b2.x + 50, y)).toBe('#ffffff');
  expect(await pixel(page, b2.x + 50, y + 1)).toBe('#000000');

  await select(page, 'B2');
  await tool(page, 'Borders').click();
  await borders.getByRole('button', { name: 'Border style' }).click();
  await menu(page, 'Border style').getByRole('menuitemradio', { name: 'Dotted' }).click();
  await borders.getByRole('button', { name: 'Top border' }).click();
  const dots = [];
  for (let x = 10; x < 14; x++) dots.push(await pixel(page, b2.x + x, b2.y - 1));
  expect(new Set(dots).has('#000000')).toBe(true);
  expect(dots.every((dot) => dot === '#000000')).toBe(false);
  await page.keyboard.press('Escape');

  // A border far down the sheet is drawn once it is scrolled to.
  await select(page, 'D200');
  await tool(page, 'Borders').click();
  await borders.getByRole('button', { name: 'Border style' }).click();
  await menu(page, 'Border style').getByRole('menuitemradio', { name: 'Solid' }).click();
  await borders.getByRole('button', { name: 'Left border' }).click();
  await page.keyboard.press('Escape');
  const d200 = await box(cell(page, 'D200'));
  await expect.poll(() => pixel(page, d200.x - 1, d200.y + 10)).toBe('#000000');
});

test('merging: the warning, one cell drawn, selecting and moving over it', async ({ page }) => {
  await newSpreadsheet(page);
  await type(page, 'A1', 'top left');
  await type(page, 'B2', 'gone');
  await select(page, 'A1:B2');
  const merge = tool(page, 'Merge cells');

  // Merging cells that hold more than the top-left value asks first.
  await merge.click();
  const warning = page.getByRole('dialog', { name: 'Merge cells' });
  await expect(warning).toContainText('only preserves the top-leftmost value');
  await warning.getByRole('button', { name: 'Cancel' }).click();
  await expect(warning).toBeHidden();
  await expect(cell(page, 'B2')).toHaveText('gone');
  await merge.click();
  await warning.getByRole('button', { name: 'OK' }).click();
  await expect(cell(page, 'B2')).toHaveCount(0);
  await expect(cell(page, 'B1')).toHaveCount(0);
  const a1 = cell(page, 'A1');
  await expect(a1).toHaveText('top left');
  expect(await box(a1)).toMatchObject({ width: 200, height: 42 });
  await expect(merge).toHaveAttribute('aria-pressed', 'true');
  await expect(nameBox(page)).toHaveValue('A1');

  // Clicking any part selects the whole merged cell.
  await select(page, 'D5');
  const a1Box = await box(a1);
  await page.mouse.click(a1Box.x + 150, a1Box.y + 32);
  await expect(nameBox(page)).toHaveValue('A1');
  await expect(a1).toHaveAttribute('aria-selected', 'true');

  // Arrow keys move over it as one cell.
  await page.keyboard.press('ArrowRight');
  await expect(nameBox(page)).toHaveValue('C1');
  await page.keyboard.press('ArrowLeft');
  await expect(nameBox(page)).toHaveValue('A1');
  await page.keyboard.press('ArrowDown');
  await expect(nameBox(page)).toHaveValue('A3');
  await page.keyboard.press('ArrowUp');
  await expect(nameBox(page)).toHaveValue('A1');
  await select(page, 'B3');
  await page.keyboard.press('ArrowUp');
  await expect(nameBox(page)).toHaveValue('A1');

  // A selection grows to take in the merged cells it touches.
  await select(page, 'C2');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(nameBox(page)).toHaveValue('A1:C2');
  // Shrinking leaves the merged cell whole; the rows it took in stay.
  await page.keyboard.press('Shift+ArrowRight');
  await expect(nameBox(page)).toHaveValue('C1:C2');
  await select(page, 'B2:C3', 'A1:C3');

  // Editing goes to the top-left.
  await select(page, 'A1');
  await page.keyboard.type('edited');
  await page.keyboard.press('Enter');
  await expect(a1).toHaveText('edited');
  await expect(nameBox(page)).toHaveValue('A3');
  await a1.dblclick();
  await expect(page.getByRole('textbox', { name: 'Cell input' })).toHaveValue('edited');
  await page.keyboard.press('Escape');

  // The menu enables what changes the selection.
  await select(page, 'A1');
  await page.getByRole('button', { name: 'Select merge type' }).click();
  const choices = menu(page, 'Merge cells');
  await expect(choices.getByRole('menuitem', { name: 'Merge all' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(choices.getByRole('menuitem', { name: 'Unmerge' })).not.toHaveAttribute(
    'aria-disabled',
  );
  await expect(choices.getByRole('menuitem', { name: 'Merge vertically' })).not.toHaveAttribute(
    'aria-disabled',
  );
  await choices.getByRole('menuitem', { name: 'Unmerge' }).click();
  await expect(cell(page, 'B2')).toHaveText('');
  await expect(cell(page, 'A1')).toHaveText('edited');
  expect((await box(cell(page, 'A1'))).width).toBe(100);

  await undo(page);
  await expect(cell(page, 'B2')).toHaveCount(0);
  await reload(page);
  await expect(cell(page, 'B2')).toHaveCount(0);
  expect(await box(cell(page, 'A1'))).toMatchObject({ width: 200, height: 42 });

  // The button unmerges a merged cell.
  await select(page, 'A1');
  await tool(page, 'Merge cells').click();
  await expect(cell(page, 'B2')).toBeVisible();
});

test('merging horizontally and vertically', async ({ page }) => {
  await newSpreadsheet(page);
  await select(page, 'A1');
  await expect(tool(page, 'Merge cells')).toBeDisabled();
  await select(page, 'B2:C3');
  await page.getByRole('button', { name: 'Select merge type' }).click();
  const choices = menu(page, 'Merge cells');
  await expect(choices.getByRole('menuitem', { name: 'Unmerge' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await choices.getByRole('menuitem', { name: 'Merge horizontally' }).click();
  await expect(cell(page, 'C2')).toHaveCount(0);
  await expect(cell(page, 'C3')).toHaveCount(0);
  expect(await box(cell(page, 'B2'))).toMatchObject({ width: 200, height: 21 });
  expect(await box(cell(page, 'B3'))).toMatchObject({ width: 200, height: 21 });

  await page.getByRole('button', { name: 'Select merge type' }).click();
  await choices.getByRole('menuitem', { name: 'Merge vertically' }).click();
  await expect(cell(page, 'B3')).toHaveCount(0);
  expect(await box(cell(page, 'B2'))).toMatchObject({ width: 100, height: 42 });
  expect(await box(cell(page, 'C2'))).toMatchObject({ width: 100, height: 42 });

  await reload(page);
  await expect(cell(page, 'B3')).toHaveCount(0);
  expect(await box(cell(page, 'C2'))).toMatchObject({ width: 100, height: 42 });
});

/** Opens a workbook with this layout, through Upload. */
async function openLayout(page: Page, layout: Record<string, unknown>) {
  await page.setViewportSize({ width: 1400, height: 820 });
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  const sheet = {
    id: 'sheet-1',
    name: 'Sheet1',
    color: null,
    hidden: false,
    layout: { rowCount: 1000, columnCount: 26, rows: [], columns: [], ...layout },
    cells: [],
    formats: [],
    horizontal: [],
    vertical: [],
    merges: [],
  };
  const file = { format: 'usual-office/workbook', version: 2, sheets: [sheet] };
  await (
    await chooser
  ).setFiles({
    name: 'Layout.usheet',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await page.getByRole('link', { name: 'Layout', exact: true }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
}

test('merged cells and borders in frozen rows and over hidden rows', async ({ page }) => {
  await openLayout(page, { frozenRows: 2, frozenColumns: 0, rows: [{ row: 5, hidden: true }] });
  // In the frozen rows.
  await select(page, 'A1:B2');
  await tool(page, 'Merge cells').click();
  await expect(cell(page, 'B2')).toHaveCount(0);
  expect(await box(cell(page, 'A1'))).toMatchObject({ width: 200, height: 42 });
  // Over a hidden row, which takes no space in the merged cell.
  await select(page, 'A5:B7');
  await tool(page, 'Merge cells').click();
  expect(await box(cell(page, 'A5'))).toMatchObject({ width: 200, height: 42 });
  await page.keyboard.press('ArrowDown');
  await expect(nameBox(page)).toHaveValue('A8');
  await page.keyboard.press('ArrowUp');
  await expect(nameBox(page)).toHaveValue('A5');

  await select(page, 'D1:D3');
  await tool(page, 'Borders').click();
  await page
    .getByRole('dialog', { name: 'Borders' })
    .getByRole('button', { name: 'All borders' })
    .click();
  await page.keyboard.press('Escape');
  await select(page, 'H40');
  const d1 = await box(cell(page, 'D1'));
  const frozenLine = () => pixel(page, d1.x + 50, d1.y + d1.height - 1);
  await expect.poll(frozenLine).toBe('#000000');
  // Scrolled down, the frozen rows keep their merged cell and borders.
  await page.getByRole('grid', { name: 'Sheet' }).evaluate((el) => el.scrollTo(0, 400));
  await expect(cell(page, 'A5')).toHaveCount(0);
  await expect.poll(frozenLine).toBe('#000000');
  await expect(cell(page, 'A1')).toBeVisible();
  await reload(page);
  await expect(cell(page, 'B2')).toHaveCount(0);
  await page.getByRole('grid', { name: 'Sheet' }).evaluate((el) => el.scrollTo(0, 0));
  expect(await box(cell(page, 'A5'))).toMatchObject({ width: 200, height: 42 });
});
