import { expect, test } from '@playwright/test';

test('a version 1 workspace keeps its files on upgrade and rename does not reopen them', async ({
  page,
}) => {
  // Start on the same origin without running the app, so this creates the old database.
  await page.goto('/icon.svg');
  await page.evaluate(async () => {
    const changed = Date.UTC(2025, 9, 28, 9);
    const created = indexedDB.open('usual-office', 1);
    created.addEventListener('upgradeneeded', () => {
      const files = created.result.createObjectStore('files', { keyPath: 'id' });
      files.put({
        id: 'kept',
        kind: 'sheet',
        name: 'Before upgrade',
        createdAt: changed,
        updatedAt: changed,
        content: JSON.stringify({
          format: 'usual-office/workbook',
          version: 1,
          sheets: [{ id: 'sheet-1', name: 'Sheet1', cells: [{ row: 0, col: 0, input: 'kept' }] }],
        }),
      });
    });
    await new Promise<void>((resolve, reject) => {
      created.addEventListener('success', () => {
        created.result.close();
        resolve();
      });
      created.addEventListener('error', () => reject(created.error));
    });
  });

  await page.clock.install({ time: new Date('2026-11-28T10:00:00Z') });
  await page.goto('/');
  await page.getByRole('button', { name: 'More actions for Before upgrade' }).click();
  await page
    .getByRole('menu', { name: 'Actions for Before upgrade' })
    .getByRole('menuitem', { name: 'Rename' })
    .click();
  const name = page.getByRole('textbox', { name: 'File name' });
  await name.fill('After upgrade');
  await name.press('Enter');
  await expect(page.getByRole('link', { name: 'After upgrade' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('row', { name: 'Earlier', exact: true })).toBeVisible();
  await expect(page.getByRole('row', { name: 'Today', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'After upgrade' }).click();
  await expect(page.getByRole('gridcell', { name: 'A1', exact: true })).toHaveText('kept');
});
