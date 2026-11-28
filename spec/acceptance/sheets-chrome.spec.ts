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

/** The toolbar's controls, in the order SHEETS-CHROME-003 gives them. */
function controls(page: Page, includeHidden = false): { name: string; at: Locator }[] {
  const bar = toolbar(page);
  const named = (name: string) => ({ name, exact: true, includeHidden });
  const size = bar.getByRole('group', named('Font size'));
  const button = (name: string) => ({
    name,
    at: bar.getByRole('button', named(name)),
  });
  return [
    ...['Search', 'Undo', 'Redo', 'Print', 'Paint format', 'Zoom'].map(button),
    ...[
      'Format as currency',
      'Format as percent',
      'Decrease decimal places',
      'Increase decimal places',
      'More formats',
      'Font',
    ].map(button),
    { name: 'Decrease font size', at: size.getByRole('button', named('Decrease font size')) },
    { name: 'Font size', at: size.getByRole('textbox', named('Font size')) },
    { name: 'Increase font size', at: size.getByRole('button', named('Increase font size')) },
    ...['Bold', 'Italic', 'Strikethrough', 'Text color', 'Fill color', 'Borders'].map(button),
    ...['Merge cells', 'Horizontal align', 'Vertical align', 'Text wrapping', 'Text rotation'].map(
      button,
    ),
    ...[
      'Insert link',
      'Insert comment',
      'Insert chart',
      'Create a filter',
      'Convert to table',
      'Functions',
      'Hide the toolbar',
    ].map(button),
  ];
}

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
    const bar = await box(toolbar(page));
    const formula = await rowBox(nameBox(page), cellInput(page));
    const sheet = await box(grid(page));
    const bottom = await rowBox(addSheet(page), tabs(page));

    expect(header.top).toBe(0);
    expect(bar.top).toBeCloseTo(header.bottom, 0);
    expect(formula.top).toBeCloseTo(bar.bottom, 0);
    expect(sheet.top).toBeCloseTo(formula.bottom, 0);
    expect(bottom.top).toBeCloseTo(sheet.bottom, 0);
    expect(bottom.bottom).toBe(height);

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

test('[SHEETS-CHROME-003] the toolbar has every control, in order, in one row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await newSpreadsheet(page);
  const bar = await box(toolbar(page));
  let previous = { name: '(the toolbar’s left edge)', right: bar.left };
  let rowTop = bar.top;
  let rowBottom = bar.bottom;
  for (const { name, at } of controls(page)) {
    const place = await box(at);
    // In order from the left, without overlapping...
    expect(place.left, `${name} is after ${previous.name}`).toBeGreaterThanOrEqual(
      previous.right - 1,
    );
    // ...in one row, inside the toolbar...
    expect(place.top, `${name} is in the toolbar's row`).toBeGreaterThanOrEqual(bar.top - 1);
    expect(place.bottom, `${name} is in the toolbar's row`).toBeLessThanOrEqual(bar.bottom + 1);
    // The controls share a vertical span, not just the same toolbar box.
    rowTop = Math.max(rowTop, place.top);
    rowBottom = Math.min(rowBottom, place.bottom);
    expect(rowTop, `${name} shares the same row`).toBeLessThan(rowBottom);
    await expect(at, `${name} is wholly inside the window`).toBeInViewport({ ratio: 1 });
    previous = { name, right: place.right };
  }
  // Hide the toolbar is at its right end.
  expect(previous.right).toBeGreaterThan(bar.right - 48);

  await expect(toolbar(page).getByRole('button', { name: 'Zoom' })).toHaveText(/^\s*100%\s*$/);
  await expect(toolbar(page).getByRole('button', { name: 'More formats' })).toHaveText(
    /^\s*123\s*$/,
  );
  await expect(toolbar(page).getByRole('button', { name: 'Font', exact: true })).toHaveText(
    /^\s*Inter\s*$/,
  );
  const size = toolbar(page).getByRole('textbox', { name: 'Font size', exact: true });
  await expect(size).toHaveValue('10');
  for (const name of ['Bold', 'Italic', 'Strikethrough']) {
    await expect(toolbar(page).getByRole('button', { name, exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  }
});

test('[SHEETS-CHROME-003] the toolbar does not wrap or scroll at a narrow width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await newSpreadsheet(page);
  const [search, ...rest] = controls(page, true);
  if (search === undefined) throw new Error('No Search control defined');
  await expect(search.at).toBeInViewport({ ratio: 1 });
  const first = await box(search.at);
  let previousRight = first.right;
  for (const { name, at } of rest) {
    // Role lookups include controls clipped off the right and hidden from assistive technology.
    const place = await box(at);
    expect(place.left, `${name} follows the controls on the left`).toBeGreaterThanOrEqual(
      previousRight - 1,
    );
    expect(place.top, `${name} does not wrap`).toBeLessThan(first.bottom);
    expect(place.bottom, `${name} does not wrap`).toBeGreaterThan(first.top);
    if (place.right <= 800) await expect(at).toBeInViewport({ ratio: 1 });
    else if (place.left >= 800) await expect(at).not.toBeInViewport();
    else {
      await expect(at).toBeInViewport();
      await expect(at).not.toBeInViewport({ ratio: 1 });
    }
    previousRight = place.right;
  }
  await search.at.hover();
  await page.mouse.wheel(800, 0);
  // Allow the wheel event to reach the compositor before reading positions.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  expect(await box(search.at)).toEqual(first);
  expect(await page.evaluate(() => window.scrollX)).toBe(0);
});

test('[SHEETS-CHROME-003] every control but Hide the toolbar is disabled, and does nothing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await newSpreadsheet(page);
  const actions = controls(page);
  for (const { name, at } of actions) {
    if (name === 'Hide the toolbar') {
      await expect(at).toBeEnabled();
    } else {
      await expect(at, `${name} is disabled`).toHaveAttribute('aria-disabled', 'true');
    }
  }
  // A nonempty cell makes unintended changes, e.g. an Undo, observable.
  await cellInput(page).click();
  await page.keyboard.type('45');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await expect(cellInput(page)).toHaveValue('45');
  const before = await toolbar(page).ariaSnapshot();
  for (const { name, at } of actions) {
    if (name === 'Hide the toolbar' || name === 'Font size') continue;
    // Playwright requires force to test activation of an aria-disabled control.
    await at.click({ force: true });
    await expect(toolbar(page), `${name} leaves the toolbar unchanged`).toMatchAriaSnapshot(before);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cellInput(page)).toHaveValue('45');
    await expect(cell(page, 'A1')).toHaveText('45');
  }

  const size = toolbar(page).getByRole('textbox', { name: 'Font size', exact: true });
  await size.click({ force: true });
  await page.keyboard.type('24');
  await expect(size).toHaveValue('10');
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

  await toolbar(page).getByRole('button', { name: 'Hide the toolbar' }).click();
  await expect(toolbar(page)).toBeHidden();
  const show = page.getByRole('button', { name: 'Show the toolbar' });
  const showAt = await box(show);
  const header = await rowBox(backLink(page), show);
  expect(showAt.left).toBeGreaterThanOrEqual((await box(page.getByRole('status'))).right);
  expect(showAt.right).toBeGreaterThan(header.right - 48);
  expect(showAt.top).toBeLessThan((await box(backLink(page))).bottom);
  expect(showAt.bottom).toBeGreaterThan((await box(backLink(page))).top);
  const formulaAfter = await rowBox(nameBox(page), cellInput(page));
  expect(formulaAfter.top).toBeCloseTo(header.bottom, 0);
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
  await toolbar(page).getByRole('button', { name: 'Hide the toolbar' }).click();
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
  await expect(all).toHaveAttribute('aria-disabled', 'true');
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
