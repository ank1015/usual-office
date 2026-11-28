import { expect, type Page, test } from '@playwright/test';

async function newSpreadsheet(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
}

function cell(page: Page, address: string) {
  return page.getByRole('gridcell', { name: address, exact: true });
}

function formulaBar(page: Page) {
  return page.getByRole('textbox', { name: 'Cell input' });
}

function tool(page: Page, name: string) {
  return page.getByRole('toolbar', { name: 'Formatting' }).getByRole('button', { name });
}

async function saved(page: Page) {
  await expect(page.getByRole('status')).toHaveText('All changes saved');
}

/** Types each input into the column's cells, from A1 down. */
async function typeDown(page: Page, inputs: string[]) {
  for (const input of inputs) await page.keyboard.type(`${input}\n`);
}

async function moreFormats(page: Page) {
  await tool(page, 'More formats').click();
  const menu = page.getByRole('menu', { name: 'More formats' });
  await expect(menu).toBeVisible();
  return menu;
}

test('typed numbers, dates and times are read as Sheets reads them', async ({ page }) => {
  await newSpreadsheet(page);
  await typeDown(page, [
    '$1,234.50',
    '12%',
    '1,234',
    '1/2/2027',
    'Jan 2, 2027',
    '3:59 PM',
    '1/2/2027 3:59 PM',
    '2027-01-02',
    '15:59:00',
    'plain words',
  ]);
  const shown: [string, string, string][] = [
    ['A1', '$1,234.50', '1234.5'],
    ['A2', '12%', '12%'],
    ['A3', '1,234', '1234'],
    ['A4', '1/2/2027', '1/2/2027'],
    ['A5', 'Jan 2, 2027', '1/2/2027'],
    ['A6', '3:59 PM', '3:59:00 PM'],
    ['A7', '1/2/2027 15:59:00', '1/2/2027 3:59:00 PM'],
    ['A8', '2027-01-02', '1/2/2027'],
    ['A9', '15:59:00', '3:59:00 PM'],
    ['A10', 'plain words', 'plain words'],
  ];
  for (const [address, display, input] of shown) {
    await expect(cell(page, address)).toHaveText(display);
    await cell(page, address).click();
    await expect(formulaBar(page)).toHaveValue(input);
  }
  // Numbers sit on the right, text on the left.
  await expect(cell(page, 'A1').locator('span')).toHaveCSS('text-align', 'right');
  await expect(cell(page, 'A10').locator('span')).toHaveCSS('text-align', 'left');

  // Typed again over a currency cell, a plain number keeps the format.
  await cell(page, 'A1').click();
  await page.keyboard.type('7\n');
  await expect(cell(page, 'A1')).toHaveText('$7.00');

  await saved(page);
  await page.reload();
  await expect(cell(page, 'A1')).toHaveText('$7.00');
  await expect(cell(page, 'A7')).toHaveText('1/2/2027 15:59:00');
});

test('currency, percent and decimal places from the toolbar, each undone', async ({ page }) => {
  await newSpreadsheet(page);
  await typeDown(page, ['1234.5']);
  await cell(page, 'A1').click();
  const a1 = cell(page, 'A1');
  await expect(a1).toHaveText('1234.5');

  await tool(page, 'Format as currency').click();
  await expect(a1).toHaveText('$1,234.50');
  await tool(page, 'Increase decimal places').click();
  await expect(a1).toHaveText('$1,234.500');
  await tool(page, 'Decrease decimal places').click();
  await tool(page, 'Decrease decimal places').click();
  await expect(a1).toHaveText('$1,234.5');
  await tool(page, 'Format as percent').click();
  await expect(a1).toHaveText('123450.00%');
  await expect(formulaBar(page)).toHaveValue('123450%');

  await tool(page, 'Undo').click();
  await expect(a1).toHaveText('$1,234.5');
  await tool(page, 'Undo').click();
  await tool(page, 'Undo').click();
  await expect(a1).toHaveText('$1,234.500');
  await tool(page, 'Undo').click();
  await expect(a1).toHaveText('$1,234.50');
  await tool(page, 'Undo').click();
  await expect(a1).toHaveText('1234.5');
  await tool(page, 'Redo').click();
  await expect(a1).toHaveText('$1,234.50');
});

test('decimal places on an automatic number turn it into a number format', async ({ page }) => {
  await newSpreadsheet(page);
  await typeDown(page, ['5', '1234.5678']);
  await cell(page, 'A1').click();
  await tool(page, 'Increase decimal places').click();
  await expect(cell(page, 'A1')).toHaveText('5.0');
  await cell(page, 'A2').click();
  await tool(page, 'Decrease decimal places').click();
  await expect(cell(page, 'A2')).toHaveText('1,234.568');
  // The whole selection takes the active cell's new format.
  await cell(page, 'A1').click();
  await cell(page, 'A2').click({ modifiers: ['Shift'] });
  await tool(page, 'Increase decimal places').click();
  await expect(cell(page, 'A1')).toHaveText('5.00');
  await expect(cell(page, 'A2')).toHaveText('1,234.57');
});

test('the More formats menu lists every format with an example', async ({ page }) => {
  await newSpreadsheet(page);
  await typeDown(page, ['46389']);
  await cell(page, 'A1').click();
  const menu = await moreFormats(page);
  const items = menu.getByRole('menuitemradio');
  await expect(items).toHaveText([
    'Automatic',
    'Plain text',
    'Number1,000.12',
    'Percent10.12%',
    'Scientific1.01E+03',
    'Accounting$ (1,000.12)',
    'Financial(1,000.12)',
    'Currency$1,000.12',
    'Currency rounded$1,000',
    'Date9/26/2008',
    'Time3:59:00 PM',
    'Date time9/26/2008 15:59:00',
    'Duration24:01:00',
  ]);
  await expect(menu.getByRole('menuitemradio', { name: 'Automatic' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(menu.getByRole('menuitem', { name: 'Custom number format…' })).toBeVisible();

  await menu
    .getByRole('menuitemradio', { name: /^Date\b/ })
    .first()
    .click();
  await expect(menu).toBeHidden();
  await expect(cell(page, 'A1')).toHaveText('1/2/2027');
  await expect(formulaBar(page)).toHaveValue('1/2/2027');

  const again = await moreFormats(page);
  await expect(again.getByRole('menuitemradio', { name: /^Date ?9\// })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(again.getByRole('menuitemradio', { name: 'Automatic' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await again.getByRole('menuitemradio', { name: 'Automatic' }).click();
  await expect(cell(page, 'A1')).toHaveText('46389');
});

test('plain text keeps what is typed as text', async ({ page }) => {
  await newSpreadsheet(page);
  const menu = await moreFormats(page);
  await menu.getByRole('menuitemradio', { name: 'Plain text' }).click();
  await page.keyboard.type('00123\n');
  await expect(cell(page, 'A1')).toHaveText('00123');
  await expect(cell(page, 'A1').locator('span')).toHaveCSS('text-align', 'left');
  await cell(page, 'A1').click();
  await expect(formulaBar(page)).toHaveValue('00123');
});

test('a custom number format, previewed then applied', async ({ page }) => {
  await newSpreadsheet(page);
  await typeDown(page, ['-1234.5']);
  await cell(page, 'A1').click();
  const menu = await moreFormats(page);
  await menu.getByRole('menuitem', { name: 'Custom number format…' }).click();

  const dialog = page.getByRole('dialog', { name: 'Custom number formats' });
  await expect(dialog).toBeVisible();
  const pattern = dialog.getByRole('textbox', { name: 'Custom number format' });
  await expect(pattern).toBeFocused();
  const apply = dialog.getByRole('button', { name: 'Apply' });
  const preview = dialog.getByRole('status', { name: 'Preview' });

  await pattern.fill('"open');
  await expect(apply).toBeDisabled();
  await pattern.fill('#,##0.0" kg";[Red](#,##0.0" kg")');
  await expect(preview).toHaveText('(1,234.5 kg)');
  await expect(preview).toHaveCSS('color', 'rgb(255, 0, 0)');
  await apply.click();
  await expect(dialog).toBeHidden();
  await expect(cell(page, 'A1')).toHaveText('(1,234.5 kg)');
  await expect(cell(page, 'A1').locator('span')).toHaveCSS('color', 'rgb(255, 0, 0)');
  await expect(formulaBar(page)).toBeFocused();

  // It opens with the cell's pattern; Escape closes it, changing nothing.
  await (await moreFormats(page)).getByRole('menuitem', { name: 'Custom number format…' }).click();
  await expect(pattern).toHaveValue('#,##0.0" kg";[Red](#,##0.0" kg")');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(formulaBar(page)).toBeFocused();

  await tool(page, 'Undo').click();
  await expect(cell(page, 'A1')).toHaveText('-1234.5');
});

test('the number format shortcuts', async ({ page }) => {
  await newSpreadsheet(page);
  await typeDown(page, ['1.5']);
  await cell(page, 'A1').click();
  const a1 = cell(page, 'A1');
  const shortcuts: [string, string][] = [
    ['1', '1.50'],
    ['2', '12:00:00 PM'],
    ['3', '12/31/1899'],
    ['4', '$1.50'],
    ['5', '150.00%'],
    ['6', '1.50E+00'],
  ];
  for (const [digit, shown] of shortcuts) {
    await page.keyboard.press(`ControlOrMeta+Shift+Digit${digit}`);
    await expect(a1).toHaveText(shown);
  }
});

test('formula results show in their cell’s format', async ({ page }) => {
  await newSpreadsheet(page);
  await page.keyboard.type('$10');
  await page.keyboard.press('Tab');
  await page.keyboard.type('=A1*3\n');
  // With no format of its own, the result takes A1's currency, as in Sheets.
  await expect(cell(page, 'B1')).toHaveText('$30.00');
  await cell(page, 'B1').click();
  await tool(page, 'Format as percent').click();
  await expect(cell(page, 'B1')).toHaveText('3000.00%');
  await expect(formulaBar(page)).toHaveValue('=A1*3');
});

test('accounting puts the $ at the cell’s left and the amount at its right', async ({ page }) => {
  await newSpreadsheet(page);
  await typeDown(page, ['1234.5']);
  await cell(page, 'A1').click();
  const menu = await moreFormats(page);
  await menu.getByRole('menuitemradio', { name: /^Accounting/ }).click();
  const a1 = cell(page, 'A1');
  await expect(a1).toHaveText('$ 1,234.50');
  const box = await a1.boundingBox();
  const dollar = await a1.getByText('$', { exact: true }).boundingBox();
  const amount = await a1.getByText('1,234.50').boundingBox();
  if (!box || !dollar || !amount) throw new Error('Not shown');
  // The fill takes up the room between them, as wide as the cell is.
  expect(dollar.x - box.x).toBeLessThan(16);
  expect(box.x + box.width - (amount.x + amount.width)).toBeLessThan(16);
  expect(amount.x - (dollar.x + dollar.width)).toBeGreaterThan(10);
});

test('fractions show as fractions, and a whole number and a fraction typed is read as one', async ({
  page,
}) => {
  await newSpreadsheet(page);
  await typeDown(page, ['1 1/4', '=A1*2']);
  await expect(cell(page, 'A1')).toHaveText('1 1/4');
  await expect(cell(page, 'A2')).toHaveText('2 1/2');
  await cell(page, 'A1').click();
  await expect(formulaBar(page)).toHaveValue('1.25');
  // A fixed denominator, by a custom format.
  const menu = await moreFormats(page);
  await menu.getByRole('menuitem', { name: 'Custom number format…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Custom number formats' });
  await dialog.getByRole('textbox', { name: 'Custom number format' }).fill('# ?/8');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(cell(page, 'A1')).toHaveText('1 2/8');
});

test('a date typed without a year is in this year', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-15T12:00:00'));
  await newSpreadsheet(page);
  await typeDown(page, ['1/2', 'Jan 3', '4-Jan-2020']);
  await expect(cell(page, 'A1')).toHaveText('1/2');
  await expect(cell(page, 'A2')).toHaveText('Jan 3');
  await expect(cell(page, 'A3')).toHaveText('4-Jan-2020');
  await cell(page, 'A1').click();
  await expect(formulaBar(page)).toHaveValue('1/2/2026');
  await cell(page, 'A2').click();
  await expect(formulaBar(page)).toHaveValue('1/3/2026');
});
