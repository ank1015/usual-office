import { expect, test } from '@playwright/test';

test('[SHEETS-RIBBON-001] five command tabs switch without losing the selection', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  const tabs = page.getByRole('tablist', { name: 'Workbook commands' });
  await expect(tabs.getByRole('tab')).toHaveText([
    'Home',
    'Insert',
    'Page Layout',
    'Formulas',
    'Data',
  ]);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('textbox', { name: 'Name box' })).toHaveValue('A2');
  await tabs.getByRole('tab', { name: 'Data' }).click();
  await expect(tabs.getByRole('tab', { name: 'Data' })).toHaveAttribute('aria-selected', 'true');
  await expect(
    page.getByRole('button', { name: 'Split Text to Columns', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Name box' })).toHaveValue('A2');
});

test('[SHEETS-RIBBON-005] a formula command opens Name Manager', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await page.getByRole('tab', { name: 'Formulas', exact: true }).click();
  await page.getByRole('button', { name: 'Name Manager', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Name Manager', exact: true })).toBeVisible();
});

test('[SHEETS-RIBBON-006] Data previews and applies a split to the selected column', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  const cell = (address: string) => page.getByRole('gridcell', { name: address, exact: true });
  await cell('A1').click();
  await page.keyboard.type('East,West');
  await page.keyboard.press('Enter');
  await cell('A1').click();
  await page.getByRole('tab', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Split Text to Columns', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Split Text to Columns', exact: true });
  await dialog.getByRole('checkbox', { name: 'Comma', exact: true }).check();
  await expect(dialog.getByRole('region', { name: 'Preview' })).toContainText('West');
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell('A1')).toHaveText('East');
  await expect(cell('B1')).toHaveText('West');
});

test('[SHEETS-RIBBON-001] the Name box opens a distant cell in the virtual grid', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  const name = page.getByRole('textbox', { name: 'Name box' });
  await name.fill('XFD1048576');
  await name.press('Enter');
  await expect(name).toHaveValue('XFD1048576');
  await expect(page.getByRole('gridcell', { name: 'XFD1048576', exact: true })).toBeInViewport();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(name).toHaveValue('A1');
});

test('[SHEETS-RIBBON-003] an inserted checkbox toggles in the grid and is undoable', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await page.getByRole('tab', { name: 'Insert', exact: true }).click();
  await page.getByRole('button', { name: 'Checkbox', exact: true }).click();
  const checkbox = page.getByRole('checkbox', { name: 'Checkbox A1', exact: true });
  await expect(checkbox).toHaveAttribute('aria-checked', 'false');
  await checkbox.click();
  await expect(checkbox).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('tab', { name: 'Home', exact: true }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(checkbox).toHaveAttribute('aria-checked', 'false');
});

test('[SHEETS-RIBBON-007] a selected range uses a consistent purple accent', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  const name = page.getByRole('textbox', { name: 'Name box' });
  await name.fill('B4:H20');
  await name.press('Enter');
  const inside = page.getByRole('gridcell', { name: 'C5', exact: true });
  const column = page.getByRole('columnheader', { name: 'C', exact: true });
  const row = page.getByRole('rowheader', { name: '5', exact: true });
  const active = page.getByRole('gridcell', { name: 'B4', exact: true });
  await expect(inside).toHaveAttribute('aria-selected', 'true');
  for (const area of [inside, column, row]) {
    await expect(area).toHaveCSS('background-color', 'rgb(236, 230, 248)');
  }
  await expect(active).toHaveCSS('outline-color', 'rgb(104, 80, 164)');
  await page.keyboard.press('F2');
  await expect(active).toHaveCSS('background-color', 'rgb(236, 230, 248)');
});
