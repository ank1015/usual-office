import { expect, type Page, test } from '@playwright/test';

import { toggleFilter } from './ribbon.ts';

// Excel's reference window, where Home shows all its groups (spec/reference/excel).
test.use({ viewport: { width: 1512, height: 806 } });

async function newSpreadsheet(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
}

function cell(page: Page, address: string) {
  return page.getByRole('gridcell', { name: address, exact: true });
}

function rowHeader(page: Page, name: string) {
  return page.getByRole('rowheader', { name, exact: true });
}

async function saved(page: Page) {
  await expect(page.getByRole('status')).toHaveText('All changes saved');
}

/** Types rows of inputs from A1, each cell ended by Tab and each row by Enter. */
async function typeRows(page: Page, rows: string[][]) {
  for (const row of rows) {
    for (const [i, input] of row.entries()) {
      await page.keyboard.type(input);
      await page.keyboard.press(i === row.length - 1 ? 'Enter' : 'Tab');
    }
  }
}

const FRUIT = [
  ['Name', 'Amount'],
  ['banana', '25'],
  ['apple', '10'],
  ['cherry', '40'],
  ['apple', '5'],
];

/** The column's text from row 1 down, for the rows shown. */
async function column(page: Page, letter: string, rows: number) {
  const texts: string[] = [];
  for (let row = 1; row <= rows; row++) {
    const at = cell(page, `${letter}${row}`);
    if ((await at.count()) > 0) texts.push((await at.textContent()) ?? '');
  }
  return texts;
}

/** Whether Sort & Filter's Filter is on. */
async function expectFilter(page: Page, on: boolean) {
  await page.getByRole('button', { name: 'Sort & Filter' }).click();
  await expect(
    page
      .getByRole('menu', { name: 'Sort & Filter' })
      .getByRole('menuitemradio', { name: 'Filter' }),
  ).toHaveAttribute('aria-checked', String(on));
  await page.keyboard.press('Escape');
}
const filterButton = (page: Page, letter: string) =>
  page.getByRole('button', { name: `Filter column ${letter}`, exact: true });
const filterMenu = (page: Page, letter: string) =>
  page.getByRole('dialog', { name: `Filter column ${letter}` });

async function withFilter(page: Page) {
  await newSpreadsheet(page);
  await typeRows(page, FRUIT);
  await cell(page, 'B3').click();
  await toggleFilter(page);
  await expect(filterButton(page, 'A')).toBeVisible();
}

test('Sort & Filter › Filter takes the data around the active cell, and pressing it again removes it', async ({
  page,
}) => {
  await newSpreadsheet(page);
  await typeRows(page, FRUIT);
  await cell(page, 'B3').click();
  await expectFilter(page, false);
  await toggleFilter(page);
  await expectFilter(page, true);
  await expect(filterButton(page, 'A')).toBeVisible();
  await expect(filterButton(page, 'B')).toBeVisible();
  await expect(filterButton(page, 'C')).toHaveCount(0);
  // The keyboard stays on the cells.
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('textbox', { name: 'Name box' })).toHaveValue('B4');

  await toggleFilter(page);
  await expectFilter(page, false);
  await expect(filterButton(page, 'A')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(filterButton(page, 'B')).toBeVisible();

  await saved(page);
  await page.reload();
  await expect(filterButton(page, 'B')).toBeVisible();
  await expectFilter(page, true);
});

test('a selected range becomes the filter', async ({ page }) => {
  await newSpreadsheet(page);
  await typeRows(page, FRUIT);
  await cell(page, 'B1').click();
  await cell(page, 'B4').click({ modifiers: ['Shift'] });
  await toggleFilter(page);
  await expect(filterButton(page, 'B')).toBeVisible();
  await expect(filterButton(page, 'A')).toHaveCount(0);
});

test('filtering by values hides rows, which take no space and which moves skip', async ({
  page,
}) => {
  await withFilter(page);
  await filterButton(page, 'A').click();
  const menu = filterMenu(page, 'A');
  await expect(menu.getByRole('checkbox')).toHaveCount(3);
  await expect(menu.getByRole('checkbox', { name: 'apple' })).toBeChecked();
  await expect(menu.getByRole('listitem').first()).toContainText('apple2');
  await menu.getByRole('checkbox', { name: 'apple' }).uncheck();
  await menu.getByRole('button', { name: 'OK' }).click();
  await expect(menu).toBeHidden();

  await expect.poll(() => column(page, 'A', 6)).toEqual(['Name', 'banana', 'cherry', '']);
  await expect(rowHeader(page, '3')).toHaveCount(0);
  await expect(rowHeader(page, '5')).toHaveCount(0);
  await expect(rowHeader(page, '4')).toBeVisible();
  await expect(filterButton(page, 'A')).toHaveAccessibleDescription('Filtered');
  await expect(filterButton(page, 'B')).not.toHaveAccessibleDescription('Filtered');
  // Row 2 sits right on row 4.
  const two = await cell(page, 'A2').boundingBox();
  const four = await cell(page, 'A4').boundingBox();
  expect(Math.round((four?.y ?? 0) - (two?.y ?? 0))).toBe(Math.round(two?.height ?? 0));

  await cell(page, 'A2').click();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('textbox', { name: 'Name box' })).toHaveValue('A4');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('textbox', { name: 'Name box' })).toHaveValue('A6');

  // Select all, then OK, shows them again; undo hides them once more.
  await filterButton(page, 'A').click();
  await expect(menu.getByRole('checkbox', { name: 'apple' })).not.toBeChecked();
  await menu.getByRole('button', { name: /^Select all/ }).click();
  await menu.getByRole('button', { name: 'OK' }).click();
  await expect
    .poll(() => column(page, 'A', 5))
    .toEqual(['Name', 'banana', 'apple', 'cherry', 'apple']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => column(page, 'A', 5)).toEqual(['Name', 'banana', 'cherry']);

  await saved(page);
  await page.reload();
  await expect(cell(page, 'A2')).toHaveText('banana');
  await expect(cell(page, 'A3')).toHaveCount(0);
  await expect(filterButton(page, 'A')).toHaveAccessibleDescription('Filtered');
});

test('the values list searches, clears, and leaves out what other columns hide', async ({
  page,
}) => {
  await withFilter(page);
  await filterButton(page, 'A').click();
  const menu = filterMenu(page, 'A');
  await menu.getByRole('searchbox', { name: 'Search values' }).fill('an');
  await expect(menu.getByRole('checkbox')).toHaveCount(1);
  await menu.getByRole('button', { name: 'Clear' }).click();
  await menu.getByRole('button', { name: 'OK' }).click();
  await expect.poll(() => column(page, 'A', 5)).toEqual(['Name', 'apple', 'cherry', 'apple']);

  await filterButton(page, 'B').click();
  const amounts = filterMenu(page, 'B');
  // banana's 25 is hidden by column A.
  await expect(amounts.getByRole('checkbox')).toHaveCount(3);
  await expect(amounts.getByRole('checkbox', { name: '25' })).toHaveCount(0);
  await amounts.getByRole('button', { name: 'Cancel' }).click();
  await expect(amounts).toBeHidden();
});

test('filtering by condition', async ({ page }) => {
  await withFilter(page);
  await filterButton(page, 'B').click();
  const menu = filterMenu(page, 'B');
  await menu.getByRole('button', { name: 'Filter by condition' }).click();
  await menu.getByRole('combobox', { name: 'Condition' }).selectOption('Greater than');
  const value = menu.getByRole('textbox', { name: 'Value', exact: true });
  await value.fill('abc');
  await expect(menu.getByRole('button', { name: 'OK' })).toBeDisabled();
  await value.fill('20');
  await menu.getByRole('button', { name: 'OK' }).click();
  await expect.poll(() => column(page, 'A', 5)).toEqual(['Name', 'banana', 'cherry']);

  await filterButton(page, 'B').click();
  await expect(menu.getByRole('combobox', { name: 'Condition' })).toHaveValue('greaterThan');
  await menu.getByRole('combobox', { name: 'Condition' }).selectOption('Is between');
  await value.fill('5');
  await menu.getByRole('textbox', { name: 'Second value' }).fill('25');
  await menu.getByRole('button', { name: 'OK' }).click();
  await expect.poll(() => column(page, 'A', 5)).toEqual(['Name', 'banana', 'apple', 'apple']);

  await filterButton(page, 'A').click();
  const names = filterMenu(page, 'A');
  await names.getByRole('button', { name: 'Filter by condition' }).click();
  await names.getByRole('combobox', { name: 'Condition' }).selectOption('Custom formula is');
  await names.getByRole('textbox', { name: 'Value', exact: true }).fill('=B2>5');
  await names.getByRole('button', { name: 'OK' }).click();
  await expect.poll(() => column(page, 'A', 5)).toEqual(['Name', 'banana', 'apple']);

  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => column(page, 'A', 5)).toEqual(['Name', 'banana', 'apple', 'apple']);
  await saved(page);
  await page.reload();
  await expect.poll(() => column(page, 'A', 5)).toEqual(['Name', 'banana', 'apple', 'apple']);
});

test('filtering by fill colour', async ({ page }) => {
  await withFilter(page);
  // Fill A3 red.
  await cell(page, 'A3').click();
  await page.getByRole('button', { name: 'Fill Color options' }).click();
  await page
    .getByRole('dialog', { name: 'Fill Color' })
    .getByRole('menuitemradio', { name: 'Red', exact: true })
    .click();
  await filterButton(page, 'A').click();
  const menu = filterMenu(page, 'A');
  await menu.getByRole('menuitem', { name: 'Filter by colour' }).hover();
  await page.getByRole('menuitem', { name: 'Fill colour' }).hover();
  await page.getByRole('menuitemradio', { name: '#ff0000' }).click();
  await expect.poll(() => column(page, 'A', 5)).toEqual(['Name', 'apple']);
  await expect(filterButton(page, 'A')).toHaveAccessibleDescription('Filtered');

  await filterButton(page, 'A').click();
  await menu.getByRole('menuitem', { name: 'Filter by colour' }).hover();
  await page.getByRole('menuitem', { name: 'None' }).click();
  await expect
    .poll(() => column(page, 'A', 5))
    .toEqual(['Name', 'banana', 'apple', 'cherry', 'apple']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => column(page, 'A', 5)).toEqual(['Name', 'apple']);
  await saved(page);
  await page.reload();
  await expect.poll(() => column(page, 'A', 5)).toEqual(['Name', 'apple']);
});

test('the filter menu sorts below the header', async ({ page }) => {
  await withFilter(page);
  await filterButton(page, 'B').click();
  await filterMenu(page, 'B').getByRole('menuitem', { name: 'Sort Z → A' }).click();
  await expect
    .poll(() => column(page, 'A', 5))
    .toEqual(['Name', 'cherry', 'banana', 'apple', 'apple']);
  await expect.poll(() => column(page, 'B', 5)).toEqual(['Amount', '40', '25', '10', '5']);
  await filterButton(page, 'A').click();
  await filterMenu(page, 'A').getByRole('menuitem', { name: 'Sort A → Z' }).click();
  await expect
    .poll(() => column(page, 'A', 5))
    .toEqual(['Name', 'apple', 'apple', 'banana', 'cherry']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(() => column(page, 'A', 5))
    .toEqual(['Name', 'cherry', 'banana', 'apple', 'apple']);
  await saved(page);
  await page.reload();
  await expect.poll(() => column(page, 'B', 5)).toEqual(['Amount', '40', '25', '10', '5']);
});

test('Ctrl+Alt+R opens the active column’s filter menu', async ({ page }) => {
  await withFilter(page);
  await cell(page, 'B2').click();
  await page.keyboard.press('Control+Alt+r');
  await expect(filterMenu(page, 'B')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(filterMenu(page, 'B')).toBeHidden();
});

async function cellMenu(page: Page, address: string) {
  await cell(page, address).click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Cell actions' });
  await menu.getByRole('menuitem', { name: 'Sort range' }).hover();
  return page.getByRole('menu', { name: 'Sort range' });
}

test('Sort range sorts the selected rows by the active cell’s column', async ({ page }) => {
  await newSpreadsheet(page);
  await typeRows(page, FRUIT);
  await cell(page, 'B2').click();
  await cell(page, 'A5').click({ modifiers: ['Shift'] });
  const sort = await cellMenu(page, 'B3');
  await sort.getByRole('menuitem', { name: 'Sort range by column B (A to Z)' }).click();
  await expect.poll(() => column(page, 'B', 5)).toEqual(['Amount', '5', '10', '25', '40']);
  await expect
    .poll(() => column(page, 'A', 5))
    .toEqual(['Name', 'apple', 'apple', 'banana', 'cherry']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => column(page, 'B', 5)).toEqual(['Amount', '25', '10', '40', '5']);
  await saved(page);
  await page.reload();
  await expect.poll(() => column(page, 'B', 5)).toEqual(['Amount', '25', '10', '40', '5']);
});

test('advanced range sorting sorts by several columns, under a header row', async ({ page }) => {
  await newSpreadsheet(page);
  await typeRows(page, FRUIT);
  await cell(page, 'A1').click();
  await cell(page, 'B5').click({ modifiers: ['Shift'] });
  const sort = await cellMenu(page, 'A1');
  await sort.getByRole('menuitem', { name: 'Advanced range sorting options' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sort range from A1 to B5' });
  await dialog.getByRole('checkbox', { name: 'Data has header row' }).check();
  await expect(dialog.getByRole('combobox', { name: 'Sort by' })).toContainText('Name');
  await dialog.getByRole('button', { name: 'Add another sort column' }).click();
  await dialog.getByRole('combobox', { name: 'Then by 1' }).selectOption('Amount');
  await dialog.getByRole('radio', { name: 'Z → A' }).nth(1).check();
  await dialog.getByRole('button', { name: 'Sort', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(() => column(page, 'A', 5))
    .toEqual(['Name', 'apple', 'apple', 'banana', 'cherry']);
  await expect.poll(() => column(page, 'B', 5)).toEqual(['Amount', '10', '5', '25', '40']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(() => column(page, 'A', 5))
    .toEqual(['Name', 'banana', 'apple', 'cherry', 'apple']);
  await saved(page);
  await page.reload();
  await expect
    .poll(() => column(page, 'A', 5))
    .toEqual(['Name', 'banana', 'apple', 'cherry', 'apple']);
});

test('the column menu sorts the sheet by its column', async ({ page }) => {
  await newSpreadsheet(page);
  await typeRows(page, FRUIT);
  await cell(page, 'A1').click();
  await page.getByRole('columnheader', { name: 'B', exact: true }).click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Column actions' });
  await menu.getByRole('menuitem', { name: 'Sort sheet A → Z' }).click();
  // Without frozen rows the header row is sorted too, text after numbers.
  await expect.poll(() => column(page, 'B', 5)).toEqual(['5', '10', '25', '40', 'Amount']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => column(page, 'B', 5)).toEqual(['Amount', '25', '10', '40', '5']);
});

test('filtering by a date relative to today follows the date while the sheet is open', async ({
  page,
}) => {
  // Two minutes before local midnight.
  await page.clock.install({ time: new Date('2026-11-28T23:58:00') });
  await newSpreadsheet(page);
  await typeRows(page, [
    ['Due', '=TODAY()'],
    ['11/28/2026'],
    ['11/29/2026'],
    ['11/20/2026'],
    ['11/22/2026'],
  ]);
  await expect(cell(page, 'B1')).toHaveText('11/28/2026');
  await cell(page, 'A2').click();
  await toggleFilter(page);
  await filterButton(page, 'A').click();
  const menu = filterMenu(page, 'A');
  await menu.getByRole('button', { name: 'Filter by condition' }).click();
  await menu.getByRole('combobox', { name: 'Condition' }).selectOption('Date is');
  const day = menu.getByRole('combobox', { name: 'Date' });
  await expect(day.getByRole('option')).toHaveText([
    'Today',
    'Tomorrow',
    'Yesterday',
    'In the past week',
    'In the past month',
    'In the past year',
    'Exact date',
  ]);
  await day.selectOption('Today');
  await expect(menu.getByRole('textbox', { name: 'Value', exact: true })).toHaveCount(0);
  await menu.getByRole('button', { name: 'OK' }).click();
  await expect.poll(() => column(page, 'A', 5)).toEqual(['Due', '11/28/2026']);

  // Past midnight, today is the 29th: TODAY() and the filter follow.
  await page.clock.fastForward(3 * 60_000);
  await expect(cell(page, 'B1')).toHaveText('11/29/2026');
  await expect.poll(() => column(page, 'A', 5)).toEqual(['Due', '11/29/2026']);

  // In the past week: from the 22nd to the 29th.
  await filterButton(page, 'A').click();
  await expect(menu.getByRole('combobox', { name: 'Condition' })).toHaveValue('dateIs');
  await expect(day).toHaveValue('today');
  await day.selectOption('In the past week');
  await menu.getByRole('button', { name: 'OK' }).click();
  await expect
    .poll(() => column(page, 'A', 5))
    .toEqual(['Due', '11/28/2026', '11/29/2026', '11/22/2026']);
  await saved(page);
  await page.reload();
  await expect
    .poll(() => column(page, 'A', 5))
    .toEqual(['Due', '11/28/2026', '11/29/2026', '11/22/2026']);
});
