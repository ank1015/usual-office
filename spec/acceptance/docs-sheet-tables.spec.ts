import { expect, test } from '@playwright/test';

test('[DOCS-INSERT-010] a linked range updates from another tab and converts to an editable table', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Document' }).click();
  await page.getByRole('tab', { name: 'Insert', exact: true }).click();
  await page.getByRole('button', { name: 'Sheet Table', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Insert Sheet Table' });
  await expect(dialog.getByRole('checkbox', { name: "Use the sheet's formatting" })).toBeChecked();
  await dialog.getByRole('textbox', { name: 'Range' }).fill('Sheet1!B2:C3');
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  const live = page.getByRole('table', { name: 'Sheet Table Sheet1!B2:C3' });
  await expect(live.getByRole('cell')).toHaveCount(4);
  await expect(page.getByRole('status').first()).toHaveText('All changes saved');
  const peer = await context.newPage();
  await peer.goto(page.url());
  await peer.getByRole('tab', { name: 'Sheet1', exact: true }).click();
  await peer.getByRole('gridcell', { name: 'B2', exact: true }).click();
  const input = peer.getByRole('textbox', { name: 'Cell input' });
  await input.fill('=6*7');
  await input.press('Enter');
  await expect(live.getByRole('cell').first()).toHaveText('42');
  await live.getByRole('cell').first().click();
  await page.getByRole('button', { name: 'Edit in Sheet' }).click();
  await expect(page.getByRole('tab', { name: 'Sheet1', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('tab', { name: 'Document1', exact: true }).click();
  await live.getByRole('cell').first().click();
  await page.getByRole('button', { name: 'Convert to Table' }).click();
  await expect(live).toHaveCount(0);
  await expect(page.getByRole('cell').first()).toHaveText('42');
});
