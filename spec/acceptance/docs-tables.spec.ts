import { expect, type Page, test } from '@playwright/test';

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const body = (page: Page) => page.getByRole('textbox', { name: 'Document', exact: true });

async function openPicker(page: Page) {
  await page.goto('/');
  await button(page, 'New spreadsheet').click();
  await button(page, 'Add').click();
  await page.getByRole('menuitem', { name: 'Document' }).click();
  await expect(body(page)).toBeFocused();
  await page.keyboard.type('Before');
  await tab(page, 'Insert').click();
  await button(page, 'Table').click();
}

test('[DOCS-INSERT-002] grid insertion, cell editing and Tab at the last cell', async ({
  page,
}) => {
  await openPicker(page);
  const grid = page.getByRole('grid', { name: 'Insert Table' });
  await expect(grid.getByRole('gridcell')).toHaveCount(80);
  const size = grid.getByRole('gridcell', { name: '2 x 1 Table', exact: true });
  await size.hover();
  await expect(page.getByText('2 x 1 Table', { exact: true })).toBeVisible();
  await size.click();
  const cells = body(page).getByRole('cell');
  await page.keyboard.type('One');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Two');
  await expect(cells.first().getByRole('paragraph')).toHaveText(['One', 'Two']);
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await expect(cells.first()).toHaveText('OneTwo');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Next');
  await page.keyboard.press('Tab');
  await expect(cells).toHaveCount(4);
  await page.keyboard.type('Last');
  await expect(cells.nth(2)).toHaveText('Last');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(cells.nth(2)).toHaveText('');
});
