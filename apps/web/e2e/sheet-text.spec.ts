import { expect, type Locator, type Page, test } from '@playwright/test';

async function newSpreadsheet(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
}

function cell(page: Page, address: string) {
  return page.getByRole('gridcell', { name: address, exact: true });
}

/** The cell's text as drawn. */
function text(page: Page, address: string) {
  return cell(page, address).locator('span');
}

function toolbar(page: Page) {
  return page.getByRole('toolbar', { name: 'Formatting' });
}

function tool(page: Page, name: string) {
  return toolbar(page).getByRole('button', { name, exact: true });
}

function sizeBox(page: Page) {
  return toolbar(page).getByRole('textbox', { name: 'Font size', exact: true });
}

function cellInput(page: Page) {
  return page.getByRole('textbox', { name: 'Cell input' });
}

async function saved(page: Page) {
  await expect(page.getByRole('status')).toHaveText('All changes saved');
}

/** Types values into cells, from A1 down. */
async function fill(page: Page, values: string[]) {
  for (const value of values) await page.keyboard.type(`${value}\n`);
}

/** The colour of the bar under a colour tool's icon. */
function bar(at: Locator) {
  return at.evaluate((el) => getComputedStyle(el, '::after').backgroundColor);
}

const strikeKeys = process.platform === 'darwin' ? 'Meta+Shift+X' : 'Alt+Shift+5';

test('the font menu lists the fonts, each in itself, and sets the font of every selected range', async ({
  page,
}) => {
  await newSpreadsheet(page);
  await fill(page, ['one', 'two', 'three']);
  await cell(page, 'A1').click();
  await expect(tool(page, 'Font')).toHaveText(/^\s*Inter\s*$/);

  await tool(page, 'Font').click();
  const menu = page.getByRole('menu', { name: 'Font' });
  const items = menu.getByRole('menuitemradio');
  const fonts = [
    'Inter',
    'Arial',
    'Georgia',
    'Times New Roman',
    'Courier New',
    'Verdana',
    'Trebuchet MS',
  ];
  await expect(items).toHaveText(fonts);
  for (const font of fonts) {
    const item = menu.getByRole('menuitemradio', { name: font });
    await expect(item).toHaveCSS('font-family', new RegExp(`^"?${font}"?,`));
    await expect(item).toHaveAttribute('aria-checked', String(font === 'Inter'));
  }

  // A1, and A3 added with Ctrl/⌘.
  await page.keyboard.press('Escape');
  await expect(cellInput(page)).toBeFocused();
  await cell(page, 'A3').click({ modifiers: ['ControlOrMeta'] });
  await tool(page, 'Font').click();
  await menu.getByRole('menuitemradio', { name: 'Georgia' }).click();
  await expect(menu).toBeHidden();
  await expect(cellInput(page)).toBeFocused();
  await expect(text(page, 'A1')).toHaveCSS('font-family', /^Georgia,/);
  await expect(text(page, 'A3')).toHaveCSS('font-family', /^Georgia,/);
  await expect(text(page, 'A2')).toHaveCSS('font-family', /^Inter,/);
  await expect(tool(page, 'Font')).toHaveText(/^\s*Georgia\s*$/);

  await tool(page, 'Font').click();
  await expect(menu.getByRole('menuitemradio', { name: 'Georgia' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(menu.getByRole('menuitemradio', { name: 'Inter' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await page.keyboard.press('Escape');
  await cell(page, 'A2').click();
  await expect(tool(page, 'Font')).toHaveText(/^\s*Inter\s*$/);
});

test('a size typed in the font size box applies on Enter or on leaving it; others are refused', async ({
  page,
}) => {
  await newSpreadsheet(page);
  await fill(page, ['one', 'two']);
  await cell(page, 'A1').click();
  const box = sizeBox(page);
  await expect(box).toHaveValue('10');

  await box.click();
  await expect(box).toBeFocused();
  await page.keyboard.type('18');
  await page.keyboard.press('Enter');
  await expect(cellInput(page)).toBeFocused();
  await expect(box).toHaveValue('18');
  await expect(text(page, 'A1')).toHaveCSS('font-size', '24px');

  // Not sizes: the box shows the size again, and nothing changes.
  for (const wrong of ['abc', '0', '401', '-5', '1e2', '']) {
    await box.click();
    await page.keyboard.press('ControlOrMeta+A');
    if (wrong === '') await page.keyboard.press('Backspace');
    else await page.keyboard.type(wrong);
    await page.keyboard.press('Enter');
    await expect(box).toHaveValue('18');
    await expect(cellInput(page)).toBeFocused();
  }
  await expect(text(page, 'A1')).toHaveCSS('font-size', '24px');

  // Escape leaves the size as it was.
  await box.click();
  await page.keyboard.type('36');
  await page.keyboard.press('Escape');
  await expect(box).toHaveValue('18');
  await expect(cellInput(page)).toBeFocused();
  await expect(text(page, 'A1')).toHaveCSS('font-size', '24px');

  // Leaving the box for a cell applies the size to the cells selected before.
  await box.click();
  await page.keyboard.type('12');
  await cell(page, 'A2').click();
  await expect(text(page, 'A1')).toHaveCSS('font-size', '16px');
  await expect(box).toHaveValue('10');
  await expect(cellInput(page)).toBeFocused();
  await page.keyboard.type('x\n');
  await expect(cell(page, 'A2')).toHaveText('x');

  // Sizes from 1 to 400, with decimals, are taken.
  await cell(page, 'A1').click();
  await box.click();
  await page.keyboard.type('400');
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('400');
  await box.click();
  await page.keyboard.type('10.5');
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('10.5');
  await expect(text(page, 'A1')).toHaveCSS('font-size', '14px');
});

test('− and + step through Sheets’ font sizes from the current size', async ({ page }) => {
  await newSpreadsheet(page);
  await fill(page, ['one']);
  await cell(page, 'A1').click();
  const box = sizeBox(page);
  const minus = tool(page, 'Decrease font size');
  const plus = tool(page, 'Increase font size');

  for (const size of ['11', '12', '14', '18', '24', '36', '48', '72', '96']) {
    await plus.click();
    await expect(box).toHaveValue(size);
  }
  await expect(text(page, 'A1')).toHaveCSS('font-size', '128px');
  await expect(cellInput(page)).toBeFocused();
  for (const size of ['72', '48', '36', '24', '18', '14', '12', '11', '10', '9', '8', '7', '6']) {
    await minus.click();
    await expect(box).toHaveValue(size);
  }

  // From a size not in the list, to the next one in it.
  await box.click();
  await page.keyboard.type('13');
  await page.keyboard.press('Enter');
  await plus.click();
  await expect(box).toHaveValue('14');
  await box.click();
  await page.keyboard.type('13');
  await page.keyboard.press('Enter');
  await minus.click();
  await expect(box).toHaveValue('12');
});

test('Bold, Italic and Strikethrough show the active cell and toggle every selected cell', async ({
  page,
}) => {
  await newSpreadsheet(page);
  await fill(page, ['one', 'two']);
  const checks: [string, string, string][] = [
    ['Bold', 'font-weight', '600'],
    ['Italic', 'font-style', 'italic'],
    ['Strikethrough', 'text-decoration-line', 'line-through'],
  ];
  for (const [name, property, on] of checks) {
    const button = tool(page, name);
    // A2 has it; A1, the active cell, does not: all get it.
    await cell(page, 'A2').click();
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(text(page, 'A2')).toHaveCSS(property, on);
    await expect(cellInput(page)).toBeFocused();

    await cell(page, 'A1').click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await cell(page, 'A2').click({ modifiers: ['Shift'] });
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(text(page, 'A1')).toHaveCSS(property, on);
    await expect(text(page, 'A2')).toHaveCSS(property, on);

    // The active cell has it: all lose it.
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(text(page, 'A1')).not.toHaveCSS(property, on);
    await expect(text(page, 'A2')).not.toHaveCSS(property, on);
  }
});

test('text color and fill color pick from the palette, show it under the icon, and reset', async ({
  page,
}) => {
  await newSpreadsheet(page);
  await fill(page, ['one', 'two']);
  await cell(page, 'A1').click();
  await cell(page, 'A2').click({ modifiers: ['Shift'] });

  const textColor = tool(page, 'Text color');
  expect(await bar(textColor)).toBe('rgb(0, 0, 0)');
  await textColor.click();
  const picker = page.getByRole('dialog', { name: 'Text color' });
  await expect(picker).toBeVisible();
  await picker.getByRole('button', { name: '#ff0000' }).click();
  await expect(picker).toBeHidden();
  await expect(cellInput(page)).toBeFocused();
  await expect(text(page, 'A1')).toHaveCSS('color', 'rgb(255, 0, 0)');
  await expect(text(page, 'A2')).toHaveCSS('color', 'rgb(255, 0, 0)');
  await expect.poll(() => bar(textColor)).toBe('rgb(255, 0, 0)');
  await textColor.click();
  await expect(picker.getByRole('button', { name: '#ff0000' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await picker.getByRole('menuitem', { name: 'Reset' }).click();
  await expect(text(page, 'A1')).toHaveCSS('color', 'rgb(31, 31, 31)');
  await expect.poll(() => bar(textColor)).toBe('rgb(0, 0, 0)');

  const fillColor = tool(page, 'Fill color');
  expect(await bar(fillColor)).toBe('rgba(0, 0, 0, 0)');
  await fillColor.click();
  const fills = page.getByRole('dialog', { name: 'Fill color' });
  await fills.getByRole('button', { name: '#fff2cc' }).click();
  await expect(fills).toBeHidden();
  await expect(cellInput(page)).toBeFocused();
  await expect(cell(page, 'A1')).toHaveCSS('background-color', 'rgb(255, 242, 204)');
  await expect(cell(page, 'A2')).toHaveCSS('background-color', 'rgb(255, 242, 204)');
  await expect.poll(() => bar(fillColor)).toBe('rgb(255, 242, 204)');
  await cell(page, 'B1').click();
  await expect.poll(() => bar(fillColor)).toBe('rgba(0, 0, 0, 0)');
  await cell(page, 'A1').click();
  await fillColor.click();
  await fills.getByRole('menuitem', { name: 'Reset' }).click();
  await expect(cell(page, 'A1')).not.toHaveCSS('background-color', 'rgb(255, 242, 204)');
  await expect(cell(page, 'A2')).toHaveCSS('background-color', 'rgb(255, 242, 204)');
});

test('the shortcuts format the selection', async ({ page }) => {
  await newSpreadsheet(page);
  await fill(page, ['one', 'two']);
  await cell(page, 'A1').click();
  await cell(page, 'A2').click({ modifiers: ['Shift'] });

  const checks: [string, string, string][] = [
    ['ControlOrMeta+B', 'font-weight', '600'],
    ['ControlOrMeta+I', 'font-style', 'italic'],
    ['ControlOrMeta+U', 'text-decoration-line', 'underline'],
  ];
  for (const [keys, property, on] of checks) {
    await page.keyboard.press(keys);
    await expect(text(page, 'A1')).toHaveCSS(property, on);
    await expect(text(page, 'A2')).toHaveCSS(property, on);
    await page.keyboard.press(keys);
    await expect(text(page, 'A1')).not.toHaveCSS(property, on);
    await expect(text(page, 'A2')).not.toHaveCSS(property, on);
  }
  await page.keyboard.press(strikeKeys);
  await expect(text(page, 'A2')).toHaveCSS('text-decoration-line', 'line-through');
  await expect(tool(page, 'Strikethrough')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press(strikeKeys);
  await expect(text(page, 'A2')).toHaveCSS('text-decoration-line', 'none');

  await page.keyboard.press('ControlOrMeta+Shift+Period');
  await expect(sizeBox(page)).toHaveValue('11');
  await page.keyboard.press('ControlOrMeta+Shift+Period');
  await expect(sizeBox(page)).toHaveValue('12');
  await expect(text(page, 'A2')).toHaveCSS('font-size', '16px');
  await page.keyboard.press('ControlOrMeta+Shift+Comma');
  await expect(sizeBox(page)).toHaveValue('11');
  // The selection is still there: the keys did not move it or type.
  await expect(cell(page, 'A2')).toHaveText('two');
  await expect(cell(page, 'A2')).toHaveAttribute('aria-selected', 'true');
});

test('the shortcuts work while a cell is edited, on that cell, and the edit goes on', async ({
  page,
}) => {
  await newSpreadsheet(page);
  await cell(page, 'A2').click();
  await page.keyboard.type('below\n');
  await cell(page, 'A1').click();
  await cell(page, 'A2').click({ modifiers: ['Shift'] });
  await page.keyboard.press('Enter');
  await page.keyboard.type('Ti');
  await page.keyboard.press('ControlOrMeta+B');
  await page.keyboard.press(strikeKeys);
  await page.keyboard.press('ControlOrMeta+Shift+Period');
  await page.keyboard.type('tle');
  await expect(cellInput(page)).toHaveValue('Title');
  await page.keyboard.press('Enter');

  await expect(cell(page, 'A1')).toHaveText('Title');
  await expect(text(page, 'A1')).toHaveCSS('font-weight', '600');
  await expect(text(page, 'A1')).toHaveCSS('text-decoration-line', 'line-through');
  await expect(text(page, 'A1')).toHaveCSS('font-size', '14.6667px');
  // Only the edited cell.
  await expect(text(page, 'A2')).toHaveCSS('font-weight', '400');
});

test('a format is undone and redone as one change, on every range', async ({ page }) => {
  await newSpreadsheet(page);
  await fill(page, ['one', 'two', 'three']);
  await cell(page, 'A1').click();
  await cell(page, 'A3').click({ modifiers: ['ControlOrMeta'] });
  await tool(page, 'Bold').click();
  await expect(text(page, 'A1')).toHaveCSS('font-weight', '600');
  await expect(text(page, 'A3')).toHaveCSS('font-weight', '600');

  await page.keyboard.press('ControlOrMeta+Z');
  await expect(text(page, 'A1')).toHaveCSS('font-weight', '400');
  await expect(text(page, 'A3')).toHaveCSS('font-weight', '400');
  await expect(tool(page, 'Bold')).toHaveAttribute('aria-pressed', 'false');

  await page.keyboard.press('ControlOrMeta+Shift+Z');
  await expect(text(page, 'A1')).toHaveCSS('font-weight', '600');
  await expect(text(page, 'A3')).toHaveCSS('font-weight', '600');

  await sizeBox(page).click();
  await page.keyboard.type('24');
  await page.keyboard.press('Enter');
  await expect(text(page, 'A1')).toHaveCSS('font-size', '32px');
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(text(page, 'A1')).toHaveCSS('font-size', '13.3333px');
  await expect(sizeBox(page)).toHaveValue('10');
  await expect(text(page, 'A1')).toHaveCSS('font-weight', '600');
});

test('text formats are kept after a reload', async ({ page }) => {
  await newSpreadsheet(page);
  await fill(page, ['Total']);
  await cell(page, 'A1').click();
  await tool(page, 'Font').click();
  await page.getByRole('menuitemradio', { name: 'Courier New' }).click();
  await sizeBox(page).click();
  await page.keyboard.type('14');
  await page.keyboard.press('Enter');
  await tool(page, 'Bold').click();
  await tool(page, 'Italic').click();
  await page.keyboard.press('ControlOrMeta+U');
  await tool(page, 'Strikethrough').click();
  await tool(page, 'Text color').click();
  await page
    .getByRole('dialog', { name: 'Text color' })
    .getByRole('button', { name: '#0000ff' })
    .click();
  await tool(page, 'Fill color').click();
  await page
    .getByRole('dialog', { name: 'Fill color' })
    .getByRole('button', { name: '#d9ead3' })
    .click();
  await saved(page);

  await page.reload();
  await expect(cell(page, 'A1')).toHaveText('Total');
  const a1 = text(page, 'A1');
  await expect(a1).toHaveCSS('font-family', /^"Courier New",/);
  await expect(a1).toHaveCSS('font-size', '18.6667px');
  await expect(a1).toHaveCSS('font-weight', '600');
  await expect(a1).toHaveCSS('font-style', 'italic');
  await expect(a1).toHaveCSS('text-decoration-line', 'underline line-through');
  await expect(a1).toHaveCSS('color', 'rgb(0, 0, 255)');
  await expect(cell(page, 'A1')).toHaveCSS('background-color', 'rgb(217, 234, 211)');
  await expect(tool(page, 'Font')).toHaveText(/^\s*Courier New\s*$/);
  await expect(sizeBox(page)).toHaveValue('14');
  for (const name of ['Bold', 'Italic', 'Strikethrough']) {
    await expect(tool(page, name)).toHaveAttribute('aria-pressed', 'true');
  }
});
