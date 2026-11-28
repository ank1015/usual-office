// The acceptance tests of spec/sheets/chrome.md.

import { expect, type Locator, type Page, test } from '@playwright/test';

async function newSpreadsheet(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
}

const grid = (page: Page) => page.getByRole('grid', { name: 'Sheet' });
const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Formatting', exact: true });
const backLink = (page: Page) =>
  page.getByRole('link', { name: 'Back to the workspace', exact: true });
const addSheet = (page: Page) => page.getByRole('button', { name: 'Add sheet', exact: true });
const tabs = (page: Page) => page.getByRole('tablist', { name: 'Sheets', exact: true });
const nameBox = (page: Page) => page.getByRole('textbox', { name: 'Name box', exact: true });
const cellInput = (page: Page) => page.getByRole('textbox', { name: 'Cell input', exact: true });
const cell = (page: Page, address: string) =>
  page.getByRole('gridcell', { name: address, exact: true });

/** Where a thing is on the page; it must be shown. */
async function box(locator: Locator) {
  await expect(locator).toBeVisible();
  const found = await locator.boundingBox();
  if (found === null) throw new Error('not shown');
  return {
    left: found.x,
    top: found.y,
    right: found.x + found.width,
    bottom: found.y + found.height,
    width: found.width,
    height: found.height,
  };
}

/** The box of a bar containing both controls, independent of tag and class names. */
async function rowBox(first: Locator, last: Locator) {
  await expect(first).toBeVisible();
  await expect(last).toBeVisible();
  const end = await last.elementHandle();
  try {
    return await first.evaluate((control, other) => {
      for (let row = control.parentElement; row; row = row.parentElement) {
        if (row.contains(other) && row.getClientRects().length) {
          const { top, bottom, right } = row.getBoundingClientRect();
          return { top, bottom, right };
        }
      }
      throw new Error('The controls are not in a common bar');
    }, end);
  } finally {
    await end.dispose();
  }
}

const commandTabs = (page: Page) => page.getByRole('tablist', { name: 'Workbook commands' });
const footerStatus = (page: Page) => page.getByRole('group', { name: 'Workbook status' });

test('[SHEETS-CHROME-001] the editor fills the window and the grid scrolls without moving the page', async ({
  page,
}) => {
  await newSpreadsheet(page);
  const heights: number[] = [];
  for (const [width, height] of [
    [800, 600],
    [1280, 720],
    [1280, 1000],
    [1600, 1000],
  ] as const) {
    await page.setViewportSize({ width, height });
    const header = await rowBox(backLink(page), page.getByRole('status'));
    const tabRow = await box(commandTabs(page));
    const bar = await box(toolbar(page));
    const formula = await rowBox(nameBox(page), cellInput(page));
    const sheet = await box(grid(page));
    const bottom = await rowBox(addSheet(page), tabs(page));

    expect(header.top).toBe(0);
    expect(tabRow.top).toBeCloseTo(header.bottom, 0);
    expect(bar.top).toBeCloseTo(tabRow.bottom, 0);
    expect(formula.top).toBeCloseTo(bar.bottom, 0);
    expect(sheet.top).toBeCloseTo(formula.bottom, 0);
    expect(bottom.top).toBeCloseTo(sheet.bottom, 0);
    const status = await box(footerStatus(page));
    expect(bottom.bottom).toBeCloseTo(status.top, 0);
    expect(status.bottom).toBe(height);

    const extent = await page.evaluate(() => {
      const root = document.scrollingElement ?? document.documentElement;
      return { scrollHeight: root.scrollHeight, scrollWidth: root.scrollWidth };
    });
    expect(extent.scrollHeight).toBeLessThanOrEqual(height);
    expect(extent.scrollWidth).toBeLessThanOrEqual(width);
    if (width === 1280) heights.push(sheet.height);
  }
  // At the same width, 1000 − 720 = 280 pixels more window means 280 pixels more grid.
  const [short, tall] = heights;
  if (short === undefined || tall === undefined) throw new Error('Missing grid measurements');
  expect(tall - short).toBeCloseTo(280, 0);

  await page.setViewportSize({ width: 800, height: 600 });
  const sheet = grid(page);
  const a1 = cell(page, 'A1');
  const before = await box(a1);
  const gridBefore = await box(sheet);
  await sheet.hover();
  await page.mouse.wheel(120, 160);
  await expect.poll(async () => (await box(a1)).top).toBeLessThan(before.top);
  await expect.poll(async () => (await box(a1)).left).toBeLessThan(before.left);
  expect(await box(sheet)).toEqual(gridBefore);
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
});

test('[SHEETS-CHROME-001] overflow scrolls the tab list, not the bottom bar or page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await newSpreadsheet(page);
  const add = addSheet(page);
  const list = tabs(page);
  const first = list.getByRole('tab', { name: 'Sheet1', exact: true });
  await expect(first).toBeInViewport({ ratio: 1 });

  // Sheet1 already exists: 19 additions append Sheet2 through Sheet20. Together their
  // labels and tab padding take more room than the bottom bar has at 800 CSS pixels.
  for (let n = 2; n <= 20; n++) {
    await add.click();
    await expect(list.getByRole('tab', { name: `Sheet${n}`, exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  }
  const last = list.getByRole('tab', { name: 'Sheet20', exact: true });
  // Check automatic reveal before any locator action can scroll the new tab into view.
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(first).not.toBeInViewport({ ratio: 1 });
  const addBefore = await box(add);
  const listBefore = await box(list);
  const gridBefore = await box(grid(page));

  await list.hover();
  await page.mouse.wheel(-4000, 0);
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(last).not.toBeInViewport({ ratio: 1 });
  // The tab contents move, but neither the bar's controls nor the page move with them.
  expect(await box(add), 'Add sheet stays fixed while the tabs scroll').toEqual(addBefore);
  await expect(add).toBeInViewport({ ratio: 1 });
  expect(await box(list)).toEqual(listBefore);
  expect(await box(grid(page))).toEqual(gridBefore);
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);

  await first.click();
  await expect(first).toHaveAttribute('aria-selected', 'true');
});

test('[SHEETS-CHROME-002] the header: the logo back to the workspace, the name, the status', async ({
  page,
}) => {
  await newSpreadsheet(page);
  const back = backLink(page);
  await expect(back).toBeVisible();
  // Verify the tiled U of Logo A, whether rendered via an image, SVG, or CSS.
  await expect(async () => {
    const screenshot = (await back.screenshot()).toString('base64');
    const tiles = await page.evaluate(async (png) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No canvas context for the logo check');
      ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, image.width, image.height);
      function color(x: number, y: number) {
        const i = 4 * (y * image.width + x);
        const [r = 255, g = 255, b = 255] = data.subarray(i, i + 3);
        return Math.max(r, g, b) < 70 ? 'ink' : g - r > 40 && g - b > 20 ? 'green' : 'blank';
      }
      let left = image.width,
        top = image.height,
        right = -1,
        bottom = -1;
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          if (color(x, y) === 'blank') continue;
          left = Math.min(left, x);
          top = Math.min(top, y);
          right = Math.max(right, x);
          bottom = Math.max(bottom, y);
        }
      }
      if (right <= left || bottom <= top) return [];
      // The three tile centers of the mock's 20-unit ink bounds are at 2.75, 10, and 17.25.
      const centers = [2.75 / 20, 10 / 20, 17.25 / 20];
      return centers.map((y) =>
        centers.map((x) =>
          color(Math.round(left + x * (right - left)), Math.round(top + y * (bottom - top))),
        ),
      );
    }, screenshot);
    expect(tiles, 'the link shows Logo A').toEqual([
      ['ink', 'blank', 'ink'],
      ['ink', 'blank', 'ink'],
      ['ink', 'green', 'ink'],
    ]);
  }).toPass({ timeout: 5000 });
  const backAt = await box(back);
  const nameAt = await box(page.getByRole('textbox', { name: 'File name' }));
  const statusAt = await box(page.getByRole('status'));
  expect(backAt.right).toBeLessThanOrEqual(nameAt.left);
  expect(nameAt.right).toBeLessThanOrEqual(statusAt.left);
  expect(Math.max(backAt.top, nameAt.top, statusAt.top)).toBeLessThan(
    Math.min(backAt.bottom, nameAt.bottom, statusAt.bottom),
  );

  await back.click();
  await expect(page.getByRole('region', { name: 'New' })).toBeVisible();
});

test('[SHEETS-CHROME-003] the Home ribbon keeps accessible formatting controls', async ({
  page,
}) => {
  await newSpreadsheet(page);
  for (const name of [
    'Undo',
    'Print',
    'Paint format',
    'Zoom',
    'More formats',
    'Font',
    'Bold',
    'Italic',
    'Strikethrough',
    'Text color',
    'Fill color',
    'Borders',
    'Merge cells',
    'Horizontal align',
    'Vertical align',
    'Text wrapping',
    'Text rotation',
    'Insert link',
    'Insert comment',
    'Insert chart',
    'Create a filter',
    'Convert to table',
    'Functions',
  ]) {
    await expect(toolbar(page).getByRole('button', { name, exact: true })).toBeVisible();
  }
  await expect(toolbar(page).getByRole('button', { name: 'Zoom' })).toHaveText(/^\s*100%\s*$/);
  await expect(toolbar(page).getByRole('button', { name: 'Font', exact: true })).toHaveText(
    /^\s*Inter\s*$/,
  );
  await expect(toolbar(page).getByRole('textbox', { name: 'Font size', exact: true })).toHaveValue(
    '10',
  );
  for (const name of ['Bold', 'Italic', 'Strikethrough']) {
    await expect(toolbar(page).getByRole('button', { name, exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  }
});

test('[SHEETS-CHROME-003] narrow ribbons keep overflowing commands reachable', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await newSpreadsheet(page);
  const find = toolbar(page).getByRole('button', { name: 'Search', exact: true });
  const functions = toolbar(page).getByRole('button', { name: 'Functions', exact: true });
  await expect(find).toBeInViewport();
  await functions.click();
  await expect(page.getByRole('menu', { name: 'Functions', exact: true })).toBeVisible();
  await expect(functions).toBeInViewport();
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
});

test('[SHEETS-CHROME-004] Hide the toolbar hides it, Show the toolbar brings it back', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await newSpreadsheet(page);
  // Use a cell other than the initial selection: resetting to A1 must not pass.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(cell(page, 'B2')).toHaveAttribute('aria-selected', 'true');
  const barHeight = (await box(toolbar(page))).height;
  const formulaBefore = await rowBox(nameBox(page), cellInput(page));
  const gridBefore = await box(grid(page));

  await page.getByRole('button', { name: 'Hide the toolbar' }).click();
  await expect(toolbar(page)).toBeHidden();
  const show = page.getByRole('button', { name: 'Show the toolbar' });
  await expect(show).toBeVisible();
  const tabRow = await box(commandTabs(page));
  const formulaAfter = await rowBox(nameBox(page), cellInput(page));
  expect(formulaAfter.top).toBeCloseTo(tabRow.bottom, 0);
  expect(formulaBefore.top - formulaAfter.top).toBeCloseTo(barHeight, 0);
  expect((await box(grid(page))).height - gridBefore.height).toBeCloseTo(barHeight, 0);

  await page.keyboard.type('7');
  await page.keyboard.press('Enter');
  await expect(cell(page, 'B2')).toHaveText('7');

  // Enter moved the selection to B3; show returns the keyboard to that cell.
  await expect(cell(page, 'B3')).toHaveAttribute('aria-selected', 'true');
  await show.click();
  await expect(toolbar(page)).toBeVisible();
  await expect(show).toBeHidden();
  expect((await rowBox(nameBox(page), cellInput(page))).top).toBeCloseTo(formulaBefore.top, 0);
  expect((await box(grid(page))).height).toBeCloseTo(gridBefore.height, 0);
  await page.keyboard.type('8');
  await page.keyboard.press('Enter');
  await expect(cell(page, 'B3')).toHaveText('8');

  // Not kept: hidden again, then opened again, the toolbar is shown.
  await page.getByRole('button', { name: 'Hide the toolbar' }).click();
  await expect(toolbar(page)).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('All changes saved');
  await page.reload();
  await expect(grid(page)).toBeVisible();
  await expect(toolbar(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show the toolbar' })).toBeHidden();
});

test('[SHEETS-CHROME-005] the formula bar: the name box, fx, and the cell input', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await newSpreadsheet(page);
  await expect(nameBox(page)).toHaveValue('A1');

  const bar = await box(toolbar(page));
  const name = await box(nameBox(page));
  const fx = await box(page.getByText('fx', { exact: true }));
  const input = await box(cellInput(page));
  const sheet = await box(grid(page));
  // Below the toolbar, above the grid; from the left: the name box, fx, the cell input.
  for (const part of [name, fx, input]) {
    expect(part.top).toBeGreaterThanOrEqual(bar.bottom);
    expect(part.bottom).toBeLessThanOrEqual(sheet.top);
  }
  expect(name.right).toBeLessThanOrEqual(fx.left);
  expect(fx.right).toBeLessThanOrEqual(input.left);
  // The cell input takes the rest of the row.
  expect(input.right).toBeGreaterThan(1280 - 32);

  await page.keyboard.press('ArrowRight');
  await expect(nameBox(page)).toHaveValue('B1');
  await page.keyboard.press('ArrowDown');
  await expect(nameBox(page)).toHaveValue('B2');
  await page.keyboard.type('=6*2');
  await page.keyboard.press('Enter');
  await expect(nameBox(page)).toHaveValue('B3');
  await page.keyboard.press('ArrowUp');
  await expect(nameBox(page)).toHaveValue('B2');
  // 6 × 2 = 12 in the grid; the formula bar shows the input, not that result.
  await expect(cell(page, 'B2')).toHaveText('12');
  await expect(cellInput(page)).toHaveValue('=6*2');
});

test('[SHEETS-CHROME-006] the bottom bar: Add sheet, All sheets, then the tabs', async ({
  page,
}) => {
  await newSpreadsheet(page);
  const list = tabs(page);
  const sheet = await box(grid(page));
  const add = await box(addSheet(page));
  const all = page.getByRole('button', { name: 'All sheets' });
  const allAt = await box(all);
  const tabsAt = await box(list);
  for (const part of [add, allAt, tabsAt])
    expect(part.top).toBeGreaterThanOrEqual(sheet.bottom - 1);
  expect(add.right).toBeLessThanOrEqual(allAt.left);
  expect(allAt.right).toBeLessThanOrEqual(tabsAt.left);
  expect(Math.max(add.top, allAt.top, tabsAt.top)).toBeLessThan(
    Math.min(add.bottom, allAt.bottom, tabsAt.bottom),
  );
  // Add sheet is before the tab list, not in it.
  await expect(list.getByRole('button', { name: 'Add sheet' })).toHaveCount(0);
  await addSheet(page).click();
  // Sheet1 already exists, so SHEETS-TABS-002 requires Sheet2, appended and opened.
  await expect(list.getByRole('tab')).toHaveText(['Sheet1', 'Sheet2']);
  await expect(list.getByRole('tab', { name: 'Sheet2' })).toHaveAttribute('aria-selected', 'true');
});

test('[SHEETS-CHROME-007] the cells show their text in Inter, at 10 points', async ({ page }) => {
  await newSpreadsheet(page);
  await page.keyboard.type('Rent');
  await page.keyboard.press('Enter');
  const a1 = cell(page, 'A1');
  await expect(a1).toHaveText('Rent');
  await expect
    .poll(() =>
      a1.evaluate(async (element) => {
        // Read the element rendering the text, rather than the gridcell wrapper.
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const text = walker.currentNode;
          if (!text.textContent?.includes('Rent') || !text.parentElement) continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          if (!range.getBoundingClientRect().width) continue;
          const { fontFamily, fontSize } = getComputedStyle(text.parentElement);
          const family = fontFamily
            .split(',')[0]
            ?.trim()
            .replace(/^["']|["']$/g, '')
            .toLowerCase();
          const fonts = await document.fonts.load(`${fontSize} Inter`, 'Rent');
          // 10 points is 10 × 96 / 72 = 13⅓ CSS pixels.
          return {
            family,
            interLoaded: fonts.some((font) => font.status === 'loaded'),
            tenPoints: Math.abs(parseFloat(fontSize) - 40 / 3) < 0.05,
          };
        }
        return null;
      }),
    )
    .toEqual({ family: 'inter', interLoaded: true, tenPoints: true });
});
