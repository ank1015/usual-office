// The acceptance test of spec/sheets/formulas.md that is about the grid: SHEETS-FORMULA-007.

import { expect, type Page, test } from '@playwright/test';

async function newSpreadsheet(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
}

function cell(page: Page, address: string) {
  return page.getByRole('gridcell', { name: address, exact: true });
}

test('[SHEETS-FORMULA-007] a cell shows its formula’s value; the formula bar, the formula', async ({
  page,
}) => {
  await newSpreadsheet(page);
  await cell(page, 'A1').click();
  await page.keyboard.type('2\n=A1*21\n=1/0\n=Z99\n');

  await expect(cell(page, 'A2')).toHaveText('42');
  await expect(cell(page, 'A3')).toHaveText('#DIV/0!');
  await expect(cell(page, 'A4')).toHaveText('');

  await cell(page, 'A2').click();
  await expect(page.getByRole('textbox', { name: 'Cell input' })).toHaveValue('=A1*21');

  // A change to A1 reaches A2 at once.
  await cell(page, 'A1').click();
  await page.keyboard.type('10\n');
  await expect(cell(page, 'A2')).toHaveText('210');
});
