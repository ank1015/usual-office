// The acceptance tests of spec/sheets/chrome.md.

import { expect, type Locator, type Page, test } from '@playwright/test';

async function newSpreadsheet(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
}

const grid = (page: Page) => page.getByRole('grid', { name: 'Sheet' });
const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Formatting' });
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

/** The toolbar's controls, in the order SHEETS-CHROME-003 gives them. */
function controls(page: Page): { name: string; at: Locator }[] {
  const bar = toolbar(page);
  const size = bar.getByRole('group', { name: 'Font size', exact: true });
  const button = (name: string) => ({
    name,
    at: bar.getByRole('button', { name, exact: true }),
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
    { name: 'Decrease font size', at: size.getByRole('button', { name: 'Decrease font size' }) },
    { name: 'Font size', at: size.getByRole('textbox', { name: 'Font size', exact: true }) },
    { name: 'Increase font size', at: size.getByRole('button', { name: 'Increase font size' }) },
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

test('[SHEETS-CHROME-001] the editor fills the window, and only the grid scrolls', async ({
  page,
}) => {
  await newSpreadsheet(page);
  const heights: Record<number, number> = {};
  for (const [width, height] of [
    [800, 600],
    [1280, 720],
    [1280, 1000],
    [1600, 1000],
  ] as const) {
    await page.setViewportSize({ width, height });
    const back = await box(page.getByRole('link', { name: 'Back to the workspace' }));
    const bar = await box(toolbar(page));
    const input = await box(cellInput(page));
    const sheet = await box(grid(page));
    const add = await box(page.getByRole('button', { name: 'Add sheet' }));

    // Top to bottom: the header, the toolbar, the formula bar, the grid, the bottom bar.
    expect(back.top).toBeGreaterThanOrEqual(0);
    expect(back.top).toBeLessThan(48);
    expect(bar.top).toBeGreaterThanOrEqual(back.bottom);
    expect(input.top).toBeGreaterThanOrEqual(bar.bottom);
    expect(sheet.top).toBeGreaterThanOrEqual(input.bottom);
    expect(add.top).toBeGreaterThanOrEqual(sheet.bottom - 1);
    // The bottom bar is at the window's bottom: its button is inside the window, near the edge.
    expect(add.bottom).toBeLessThanOrEqual(height);
    expect(add.bottom).toBeGreaterThan(height - 48);

    // The page itself does not scroll.
    const extent = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(extent.scrollHeight).toBeLessThanOrEqual(height);
    expect(extent.scrollWidth).toBeLessThanOrEqual(width);
    heights[height] = sheet.height;
  }
  // The grid takes the height left: 280 pixels more window, 280 pixels more grid.
  expect(Math.abs((heights[1000] ?? 0) - (heights[720] ?? 0) - 280)).toBeLessThanOrEqual(2);
});

test('[SHEETS-CHROME-002] the header: the logo back to the workspace, the name, the status', async ({
  page,
}) => {
  await newSpreadsheet(page);
  const back = page.getByRole('link', { name: 'Back to the workspace' });
  await expect(back.locator('svg, img').first()).toBeVisible();
  const backAt = await box(back);
  const nameAt = await box(page.getByRole('textbox', { name: 'File name' }));
  const statusAt = await box(page.getByRole('status'));
  expect(backAt.right).toBeLessThanOrEqual(nameAt.left);
  expect(nameAt.right).toBeLessThanOrEqual(statusAt.left);

  await back.click();
  await expect(page.getByRole('region', { name: 'New' })).toBeVisible();
});

test('[SHEETS-CHROME-003] the toolbar has every control, in order, in one row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await newSpreadsheet(page);
  const bar = await box(toolbar(page));
  let previous = { name: '(the toolbar’s left edge)', right: 0 };
  for (const { name, at } of controls(page)) {
    const place = await box(at);
    // In order from the left, without overlapping...
    expect(place.left, `${name} is after ${previous.name}`).toBeGreaterThanOrEqual(
      previous.right - 1,
    );
    // ...in one row, inside the toolbar...
    expect(place.top, `${name} is in the toolbar's row`).toBeGreaterThanOrEqual(bar.top - 1);
    expect(place.bottom, `${name} is in the toolbar's row`).toBeLessThanOrEqual(bar.bottom + 1);
    // ...and wholly inside the window.
    expect(place.right, `${name} is inside the window`).toBeLessThanOrEqual(1280);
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

test('[SHEETS-CHROME-003] every control but Hide the toolbar is disabled, and does nothing', async ({
  page,
}) => {
  await newSpreadsheet(page);
  for (const { name, at } of controls(page)) {
    if (name === 'Hide the toolbar') {
      await expect(at).not.toHaveAttribute('aria-disabled', 'true');
    } else {
      await expect(at, `${name} is disabled`).toHaveAttribute('aria-disabled', 'true');
    }
  }
  // Playwright clicks a disabled control only when forced (spec/README.md, the checklist).
  const bold = toolbar(page).getByRole('button', { name: 'Bold', exact: true });
  await bold.click({ force: true });
  await expect(bold).toHaveAttribute('aria-pressed', 'false');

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
  const barHeight = (await box(toolbar(page))).height;
  const inputBefore = await box(cellInput(page));
  const gridBefore = await box(grid(page));
  const status = await box(page.getByRole('status'));

  await toolbar(page).getByRole('button', { name: 'Hide the toolbar' }).click();
  await expect(toolbar(page)).toBeHidden();
  const show = page.getByRole('button', { name: 'Show the toolbar' });
  const showAt = await box(show);
  // At the header's right end: in the header's row, after the status, near the window's edge.
  expect(showAt.left).toBeGreaterThanOrEqual(status.right);
  expect(showAt.top).toBeLessThan(status.bottom);
  expect(showAt.right).toBeGreaterThan(1280 - 64);
  // The formula bar moves up by the toolbar's height, and the grid takes that height.
  const inputAfter = await box(cellInput(page));
  expect(Math.abs(inputBefore.top - inputAfter.top - barHeight)).toBeLessThanOrEqual(2);
  const gridAfter = await box(grid(page));
  expect(Math.abs(gridAfter.height - gridBefore.height - barHeight)).toBeLessThanOrEqual(2);

  // The keyboard is back on the cells: typing goes into A1, the selected cell.
  await page.keyboard.type('7');
  await page.keyboard.press('Enter');
  await expect(cell(page, 'A1')).toHaveText('7');

  await show.click();
  await expect(toolbar(page)).toBeVisible();
  await expect(show).toBeHidden();
  // Enter moved the selection to A2; typing goes there.
  await page.keyboard.type('8');
  await page.keyboard.press('Enter');
  await expect(cell(page, 'A2')).toHaveText('8');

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
  await page.keyboard.type('12');
  await page.keyboard.press('Enter');
  await expect(nameBox(page)).toHaveValue('B3');
  await page.keyboard.press('ArrowUp');
  await expect(nameBox(page)).toHaveValue('B2');
  await expect(cellInput(page)).toHaveValue('12');

  // The name box cannot be typed into here.
  await nameBox(page).click({ force: true });
  await page.keyboard.type('C5');
  await expect(nameBox(page)).toHaveValue('B2');
});

test('[SHEETS-CHROME-006] the bottom bar: Add sheet, All sheets, then the tabs', async ({
  page,
}) => {
  await newSpreadsheet(page);
  const tabs = page.getByRole('tablist', { name: 'Sheets' });
  const sheet = await box(grid(page));
  const add = await box(page.getByRole('button', { name: 'Add sheet' }));
  const all = page.getByRole('button', { name: 'All sheets' });
  const allAt = await box(all);
  const tabsAt = await box(tabs);
  for (const part of [add, allAt, tabsAt])
    expect(part.top).toBeGreaterThanOrEqual(sheet.bottom - 1);
  expect(add.right).toBeLessThanOrEqual(allAt.left);
  expect(allAt.right).toBeLessThanOrEqual(tabsAt.left);
  await expect(all).toHaveAttribute('aria-disabled', 'true');
  // Add sheet is before the tab list, not in it.
  await expect(tabs.getByRole('tab')).toHaveText(['Sheet1']);
  await expect(tabs.getByRole('button', { name: 'Add sheet' })).toHaveCount(0);
});

test('[SHEETS-CHROME-007] the cells show their text in Inter, at 10 points', async ({ page }) => {
  await newSpreadsheet(page);
  await page.keyboard.type('Rent');
  await page.keyboard.press('Enter');
  const a1 = cell(page, 'A1');
  await expect(a1).toHaveText('Rent');
  const style = await a1.evaluate((element) => {
    // The text's own element, where the cell draws it inside itself.
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const text = walker.nextNode();
    const holder = text?.parentElement ?? element;
    const { fontFamily, fontSize } = getComputedStyle(holder);
    return { fontFamily, fontSize };
  });
  expect(style.fontFamily).toMatch(/^"?Inter"?(,|$)/);
  // 10 points is 13⅓ CSS pixels.
  expect(Math.abs(parseFloat(style.fontSize) - 40 / 3)).toBeLessThan(0.05);
});
