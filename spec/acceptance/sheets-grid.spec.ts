// The acceptance tests of spec/sheets/grid.md.

import { expect, type Locator, type Page, test } from '@playwright/test';

async function newSpreadsheet(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(grid(page)).toBeVisible();
}

const grid = (page: Page) => page.getByRole('grid', { name: 'Sheet' });
const nameBox = (page: Page) => page.getByRole('textbox', { name: 'Name box', exact: true });
const cellInput = (page: Page) => page.getByRole('textbox', { name: 'Cell input', exact: true });
const cell = (page: Page, address: string) =>
  page.getByRole('gridcell', { name: address, exact: true });
const columnHeader = (page: Page, name: string) =>
  page.getByRole('columnheader', { name, exact: true });
const rowHeader = (page: Page, name: string) => page.getByRole('rowheader', { name, exact: true });
const selectedCells = (page: Page) => grid(page).locator('[role="gridcell"][aria-selected="true"]');

async function center(locator: Locator) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  if (box === null) throw new Error('not shown');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function drag(page: Page, from: Locator, to: Locator) {
  const a = await center(from);
  const b = await center(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2);
  await page.mouse.move(b.x, b.y);
  await page.mouse.up();
}

/**
 * Types each input into a cell, from the active one down: Enter keeps it and moves to the cell
 * below. An empty input leaves its cell as it is (Enter on a cell not being edited edits it).
 */
async function typeDown(page: Page, inputs: string[]) {
  for (const input of inputs) {
    if (input === '') {
      await page.keyboard.press('ArrowDown');
    } else {
      await page.keyboard.type(input);
      await page.keyboard.press('Enter');
    }
  }
}

/** Selects a cell by clicking it; it must be in view. */
async function select(page: Page, address: string) {
  await cell(page, address).click();
  await expect(nameBox(page)).toHaveValue(address);
}

async function scrollGrid(page: Page, to: 'bottom' | 'right' | 'middle') {
  await grid(page).evaluate((element, where) => {
    if (where === 'bottom') element.scrollTop = element.scrollHeight;
    if (where === 'right') element.scrollLeft = element.scrollWidth;
    if (where === 'middle') element.scrollTop = element.scrollHeight / 2;
  }, to);
}

async function atMost2000Cells(page: Page) {
  await expect(page.getByRole('gridcell').first()).toBeVisible();
  // count() does not wait: the cells are there, from the line above.
  expect(await page.getByRole('gridcell').count()).toBeLessThanOrEqual(2000);
}

async function goTo(page: Page, address: string) {
  await nameBox(page).fill(address);
  await nameBox(page).press('Enter');
}

test.describe('[SHEETS-GRID-001] rows and columns', () => {
  test('a new sheet has rows 1 to 1000 and columns A to Z, with Select all', async ({ page }) => {
    await newSpreadsheet(page);
    await expect(columnHeader(page, 'A')).toBeVisible();
    await expect(rowHeader(page, '1')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Select all' })).toBeVisible();

    await scrollGrid(page, 'right');
    await expect(columnHeader(page, 'Z')).toBeVisible();
    await expect(cell(page, 'Z1')).toBeVisible();
    await expect(columnHeader(page, 'AA')).toHaveCount(0);

    await scrollGrid(page, 'bottom');
    await expect(rowHeader(page, '1000')).toBeVisible();
    await expect(cell(page, 'Z1000')).toBeVisible();
    await expect(rowHeader(page, '1001')).toHaveCount(0);
  });

  test('columns are 100 pixels wide and rows 21 tall', async ({ page }) => {
    await newSpreadsheet(page);
    const b2 = await cell(page, 'B2').boundingBox();
    expect(b2).not.toBeNull();
    expect(Math.abs((b2?.width ?? 0) - 100)).toBeLessThanOrEqual(1);
    expect(Math.abs((b2?.height ?? 0) - 21)).toBeLessThanOrEqual(1);
  });

  test('the headers stay as the grid scrolls', async ({ page }) => {
    await newSpreadsheet(page);
    await scrollGrid(page, 'middle');
    // Row 1 is scrolled away, but the column headers are still at the grid's top.
    await expect(rowHeader(page, '1')).not.toBeInViewport();
    await expect(columnHeader(page, 'A')).toBeInViewport({ ratio: 1 });
    await scrollGrid(page, 'right');
    await expect(rowHeader(page, '510')).toBeInViewport();
  });

  test('never more than 2,000 cells in the page, even with 100,000 rows', async ({ page }) => {
    await newSpreadsheet(page);
    await atMost2000Cells(page);
    await scrollGrid(page, 'middle');
    await atMost2000Cells(page);

    await scrollGrid(page, 'bottom');
    await page.getByRole('textbox', { name: 'Rows to add' }).fill('99000');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await scrollGrid(page, 'bottom');
    // 1000 + 99,000 rows.
    await expect(rowHeader(page, '100000')).toBeVisible();
    await atMost2000Cells(page);
    await scrollGrid(page, 'middle');
    await expect(rowHeader(page, '50000')).toBeVisible();
    await atMost2000Cells(page);
  });
});

test('[SHEETS-GRID-002] Add adds the rows asked for at the end, and they are kept', async ({
  page,
}) => {
  await newSpreadsheet(page);
  await scrollGrid(page, 'bottom');
  const rows = page.getByRole('textbox', { name: 'Rows to add' });
  const add = page.getByRole('button', { name: 'Add', exact: true });
  await expect(rows).toHaveValue('1000');
  await expect(add).not.toHaveAttribute('aria-disabled', 'true');

  for (const wrong of ['0', '100001', '2.5', 'abc', '']) {
    await rows.fill(wrong);
    await expect(add, wrong).toHaveAttribute('aria-disabled', 'true');
    // Playwright clicks a disabled control only when forced (spec/README.md, the checklist).
    await add.click({ force: true });
  }
  await scrollGrid(page, 'bottom');
  await expect(rowHeader(page, '1000')).toBeVisible();
  await expect(rowHeader(page, '1001')).toHaveCount(0);

  await rows.fill('5');
  await add.click();
  await scrollGrid(page, 'bottom');
  await expect(rowHeader(page, '1005')).toBeVisible();
  await expect(rowHeader(page, '1006')).toHaveCount(0);

  await expect(page.getByRole('status')).toHaveText('All changes saved');
  await page.reload();
  await expect(grid(page)).toBeVisible();
  await scrollGrid(page, 'bottom');
  await expect(rowHeader(page, '1005')).toBeVisible();
  await expect(rowHeader(page, '1006')).toHaveCount(0);
});

test('[SHEETS-GRID-003] a spreadsheet opens with A1 selected and active', async ({ page }) => {
  await newSpreadsheet(page);
  await expect(nameBox(page)).toHaveValue('A1');
  await expect(cell(page, 'A1')).toHaveAttribute('aria-selected', 'true');
  await expect(cell(page, 'B1')).toHaveAttribute('aria-selected', 'false');
  await expect(selectedCells(page)).toHaveCount(1);
});

test.describe('[SHEETS-GRID-004] selecting with the mouse', () => {
  test('click, drag and shift-click select cells and ranges', async ({ page }) => {
    await newSpreadsheet(page);
    await select(page, 'C3');
    await expect(selectedCells(page)).toHaveCount(1);
    await expect(cell(page, 'C3')).toHaveAttribute('aria-selected', 'true');

    await drag(page, cell(page, 'B2'), cell(page, 'C4'));
    await expect(nameBox(page)).toHaveValue('B2:C4');
    // B2:C4 is 2 columns by 3 rows.
    await expect(selectedCells(page)).toHaveCount(6);
    await expect(cell(page, 'D4')).toHaveAttribute('aria-selected', 'false');
    // The drag started on B2: it is active, and typing goes into it.
    await typeDown(page, ['x']);
    await expect(cell(page, 'B2')).toHaveText('x');

    await select(page, 'B2');
    await cell(page, 'D5').click({ modifiers: ['Shift'] });
    await expect(nameBox(page)).toHaveValue('B2:D5');
    // 3 columns by 4 rows; B2 stays active.
    await expect(selectedCells(page)).toHaveCount(12);
    await expect(cellInput(page)).toHaveValue('x');
  });

  test('headers select whole columns and rows, and Select all every cell', async ({ page }) => {
    await newSpreadsheet(page);
    await select(page, 'C1');
    await typeDown(page, ['top of C']);

    await columnHeader(page, 'C').click();
    await expect(nameBox(page)).toHaveValue('C1:C1000');
    await expect(cell(page, 'C2')).toHaveAttribute('aria-selected', 'true');
    await expect(cell(page, 'B2')).toHaveAttribute('aria-selected', 'false');
    await expect(cellInput(page)).toHaveValue('top of C');

    await rowHeader(page, '3').click();
    await expect(nameBox(page)).toHaveValue('A3:Z3');
    await expect(cell(page, 'D3')).toHaveAttribute('aria-selected', 'true');
    await expect(cell(page, 'D4')).toHaveAttribute('aria-selected', 'false');

    await drag(page, columnHeader(page, 'B'), columnHeader(page, 'D'));
    await expect(nameBox(page)).toHaveValue('B1:D1000');

    await select(page, 'A2');
    await rowHeader(page, '4').click({ modifiers: ['Shift'] });
    await expect(nameBox(page)).toHaveValue('A2:Z4');

    await page.getByRole('button', { name: 'Select all' }).click();
    await expect(nameBox(page)).toHaveValue('A1:Z1000');
    await expect(cell(page, 'H10')).toHaveAttribute('aria-selected', 'true');
    await expect(cellInput(page)).toHaveValue('');
  });

  test('Ctrl-click adds a range, and the cell clicked is active', async ({ page }) => {
    await newSpreadsheet(page);
    await select(page, 'D4');
    await typeDown(page, ['d4']);
    await drag(page, cell(page, 'A1'), cell(page, 'B2'));
    await cell(page, 'D4').click({ modifiers: ['ControlOrMeta'] });
    // The name box holds the last range; A1:B2 (4 cells) stays selected, with D4.
    await expect(nameBox(page)).toHaveValue('D4');
    await expect(selectedCells(page)).toHaveCount(5);
    await expect(cell(page, 'A1')).toHaveAttribute('aria-selected', 'true');
    await expect(cellInput(page)).toHaveValue('d4');
  });
});

test.describe('[SHEETS-GRID-005] moving with the keyboard', () => {
  test('arrows move and select one cell, and stop at the edge', async ({ page }) => {
    await newSpreadsheet(page);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await expect(nameBox(page)).toHaveValue('A1');
    await drag(page, cell(page, 'B2'), cell(page, 'C3'));
    await page.keyboard.press('ArrowRight');
    // From the active cell, B2.
    await expect(nameBox(page)).toHaveValue('C2');
    await expect(selectedCells(page)).toHaveCount(1);
  });

  test('Shift+arrows move the far corner, and the active cell stays', async ({ page }) => {
    await newSpreadsheet(page);
    await select(page, 'B2');
    await typeDown(page, ['b2']);
    await select(page, 'B2');
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(nameBox(page)).toHaveValue('B2:D3');
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(nameBox(page)).toHaveValue('B2:C3');
    // The far corner is C3: up once makes it C2, up again C1, past the active cell.
    await page.keyboard.press('Shift+ArrowUp');
    await expect(nameBox(page)).toHaveValue('B2:C2');
    await page.keyboard.press('Shift+ArrowUp');
    await expect(nameBox(page)).toHaveValue('B1:C2');
    await expect(cellInput(page)).toHaveValue('b2');
  });

  test('Ctrl+arrows move to the data edge, as Sheets does', async ({ page }) => {
    await newSpreadsheet(page);
    // A1:A5 hold something, A6 and A7 do not, A8 does, A9 does not, A10 does.
    await typeDown(page, ['1', '2', '3', '4', '5', '', '', '8', '', '10']);
    await page.keyboard.press('ControlOrMeta+Home');
    await expect(nameBox(page)).toHaveValue('A1');

    const steps: [string, string][] = [
      // A1 and A2 hold something: to the end of the run, A5.
      ['ControlOrMeta+ArrowDown', 'A5'],
      // A6 is empty: to the first that holds something, A8.
      ['ControlOrMeta+ArrowDown', 'A8'],
      // A9 is empty: to A10.
      ['ControlOrMeta+ArrowDown', 'A10'],
      // Nothing below: to the sheet's edge.
      ['ControlOrMeta+ArrowDown', 'A1000'],
      // Up from A1000, empty, to the first that holds something: A10.
      ['ControlOrMeta+ArrowUp', 'A10'],
      // Nothing to the right of A10: to column Z.
      ['ControlOrMeta+ArrowRight', 'Z10'],
      ['ControlOrMeta+ArrowLeft', 'A10'],
    ];
    for (const [key, to] of steps) {
      await page.keyboard.press(key);
      await expect(nameBox(page), key).toHaveValue(to);
    }

    await page.keyboard.press('ControlOrMeta+Home');
    await page.keyboard.press('ControlOrMeta+Shift+ArrowDown');
    await expect(nameBox(page)).toHaveValue('A1:A5');
  });

  test('Home, Ctrl+Home and Ctrl+End', async ({ page }) => {
    await newSpreadsheet(page);
    await page.keyboard.press('ControlOrMeta+End');
    // Nothing holds anything yet.
    await expect(nameBox(page)).toHaveValue('A1');
    await select(page, 'C2');
    await typeDown(page, ['c2']);
    await select(page, 'A7');
    await typeDown(page, ['a7']);
    await select(page, 'D4');
    await page.keyboard.press('Home');
    await expect(nameBox(page)).toHaveValue('A4');
    // The last row holding something is 7, the last column C.
    await page.keyboard.press('ControlOrMeta+End');
    await expect(nameBox(page)).toHaveValue('C7');
    await page.keyboard.press('ControlOrMeta+Home');
    await expect(nameBox(page)).toHaveValue('A1');
  });

  test('Page Down and Page Up move by the rows wholly in view', async ({ page }) => {
    await newSpreadsheet(page);
    await expect(rowHeader(page, '1')).toBeVisible();
    const inView = await grid(page).evaluate((element) => {
      const sheet = element.getBoundingClientRect();
      const header = element.querySelector('[role="columnheader"]')?.getBoundingClientRect();
      const top = header?.bottom ?? sheet.top;
      const bottom = sheet.top + element.clientTop + element.clientHeight;
      return [...element.querySelectorAll('[role="rowheader"]')].filter((row) => {
        const box = row.getBoundingClientRect();
        return box.top >= top - 0.5 && box.bottom <= bottom + 0.5;
      }).length;
    });
    expect(inView).toBeGreaterThan(5);
    await page.keyboard.press('PageDown');
    await expect(nameBox(page)).toHaveValue(`A${1 + inView}`);
    await expect(cell(page, `A${1 + inView}`)).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('PageUp');
    await expect(nameBox(page)).toHaveValue('A1');
    await page.keyboard.press('PageUp');
    await expect(nameBox(page)).toHaveValue('A1');
  });

  test('Ctrl+A, Shift+Space and Ctrl+Space', async ({ page }) => {
    await newSpreadsheet(page);
    await select(page, 'B3');
    await typeDown(page, ['b3']);
    await select(page, 'B3');

    await page.keyboard.press('ControlOrMeta+a');
    await expect(nameBox(page)).toHaveValue('A1:Z1000');
    await expect(cell(page, 'J20')).toHaveAttribute('aria-selected', 'true');
    await expect(cellInput(page)).toHaveValue('b3');

    await select(page, 'B3');
    await page.keyboard.press('Shift+Space');
    await expect(nameBox(page)).toHaveValue('A3:Z3');
    await expect(cellInput(page)).toHaveValue('b3');

    await select(page, 'B3');
    await page.keyboard.press('ControlOrMeta+Space');
    await expect(nameBox(page)).toHaveValue('B1:B1000');
    await expect(cellInput(page)).toHaveValue('b3');
    // Neither started editing: B3 still holds what it did.
    await expect(cell(page, 'B3')).toHaveText('b3');
  });

  test('Delete empties every cell of every range selected', async ({ page }) => {
    await newSpreadsheet(page);
    await select(page, 'B2');
    await typeDown(page, ['b2', 'b3']);
    await select(page, 'D4');
    await typeDown(page, ['d4', 'd5']);

    await drag(page, cell(page, 'B2'), cell(page, 'B3'));
    await cell(page, 'D4').click({ modifiers: ['ControlOrMeta'] });
    await page.keyboard.press('Delete');
    await expect(cell(page, 'B2')).toHaveText('');
    await expect(cell(page, 'B3')).toHaveText('');
    await expect(cell(page, 'D4')).toHaveText('');
    await expect(cell(page, 'D5')).toHaveText('d5');
  });

  test('moving keeps the active cell wholly in view', async ({ page }) => {
    await newSpreadsheet(page);
    for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown');
    await expect(nameBox(page)).toHaveValue('A41');
    await expect(cell(page, 'A41')).toBeInViewport({ ratio: 1 });
    for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowRight');
    await expect(nameBox(page)).toHaveValue('P41');
    await expect(cell(page, 'P41')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('ControlOrMeta+Home');
    await expect(cell(page, 'A1')).toBeInViewport({ ratio: 1 });
  });
});

test.describe('[SHEETS-GRID-006] the name box', () => {
  test('a cell or range typed is selected, and the keyboard goes back to the cells', async ({
    page,
  }) => {
    await newSpreadsheet(page);
    await goTo(page, 'c5');
    await expect(nameBox(page)).toHaveValue('C5');
    await expect(selectedCells(page)).toHaveCount(1);
    await typeDown(page, ['z']);
    await expect(cell(page, 'C5')).toHaveText('z');

    await select(page, 'B2');
    await typeDown(page, ['b2']);
    // D4:B2 is B2:D4; its top-left, B2, is active.
    await goTo(page, 'D4:B2');
    await expect(nameBox(page)).toHaveValue('B2:D4');
    await expect(selectedCells(page)).toHaveCount(9);
    await expect(cellInput(page)).toHaveValue('b2');

    await goTo(page, 'B:B');
    await expect(nameBox(page)).toHaveValue('B1:B1000');
    await goTo(page, '3:3');
    await expect(nameBox(page)).toHaveValue('A3:Z3');

    await goTo(page, 'H900');
    await expect(nameBox(page)).toHaveValue('H900');
    await expect(cell(page, 'H900')).toBeInViewport({ ratio: 1 });
  });

  test('what is not a cell or range selects nothing; Escape leaves it as it was', async ({
    page,
  }) => {
    await newSpreadsheet(page);
    await select(page, 'B2');
    for (const wrong of ['hello', 'ZZZ0', 'A1001']) {
      await goTo(page, wrong);
      await expect(nameBox(page), wrong).toHaveValue('B2');
    }
    // The keyboard is back on the cells, B2 still selected.
    await typeDown(page, ['still b2']);
    await expect(cell(page, 'B2')).toHaveText('still b2');

    await nameBox(page).fill('F7');
    await nameBox(page).press('Escape');
    // B3 is active after the Enter above.
    await expect(nameBox(page)).toHaveValue('B3');
    await typeDown(page, ['b3']);
    await expect(cell(page, 'B3')).toHaveText('b3');
  });
});
