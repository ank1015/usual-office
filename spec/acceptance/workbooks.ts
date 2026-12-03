import type { Page } from '@playwright/test';

export async function newSheet(page: Page) {
  await page.getByRole('button', { name: 'New workbook', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'New workbook' })
    .getByRole('button', { name: 'Sheet', exact: true })
    .click();
}

export async function chooseImport(page: Page) {
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import', exact: true });
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Choose file' }).click();
  return chooser;
}

/** Start with the file store written by the old upload flow. */
export async function legacyUpload(page: Page, name: string, bytes: Buffer) {
  await page.goto('/icon.svg');
  await page.evaluate(
    async ({ name, data }) => {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('usual-office', 1);
        request.onupgradeneeded = () => {
          request.result
            .createObjectStore('files', { keyPath: 'id' })
            .put({
              id: 'legacy-upload',
              kind: 'upload',
              name,
              createdAt: 1,
              updatedAt: 1,
              content: new File([Uint8Array.from(data)], name),
            });
        };
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
        request.onerror = () => reject(request.error);
      });
    },
    { name, data: Array.from(bytes) },
  );
  await page.goto('/');
}
