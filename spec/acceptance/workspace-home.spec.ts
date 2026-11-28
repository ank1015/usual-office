// The acceptance tests of spec/workspace/home.md.

import { expect, type Page, test } from '@playwright/test';

// The spec's dates are shown in the browser's language and time zone: these tests are in US
// English, in UTC.
test.use({ locale: 'en-US', timezoneId: 'UTC' });

/** Fails the test if the page opens the browser's own dialog (WORKSPACE-HOME-011). */
function noBrowserDialogs(page: Page) {
  page.on('dialog', (dialog) => {
    void dialog.dismiss();
    throw new Error(`The page opened the browser's own ${dialog.type()} dialog.`);
  });
}

function files(page: Page) {
  return page.getByRole('table', { name: 'Files' });
}

/** The first cell of each row of the files table, header row left out: names, and group rows. */
async function rows(page: Page): Promise<string[]> {
  // Read once the list is there: allInnerTexts does not wait.
  await expect(files(page).getByRole('row').nth(1)).toBeVisible();
  const texts = await files(page).getByRole('row').allInnerTexts();
  return texts.slice(1).map((text) => (text.split(/[\t\n]/)[0] ?? '').trim());
}

/** Makes a spreadsheet from the workspace, names it, and comes back to the workspace. */
async function make(page: Page, name: string, a1?: string) {
  await page.goto('/');
  await page
    .getByRole('region', { name: 'New' })
    .getByRole('button', { name: 'New spreadsheet' })
    .click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
  const title = page.getByRole('textbox', { name: 'File name' });
  await title.fill(name);
  await title.press('Enter');
  if (a1 !== undefined) {
    await page.getByRole('gridcell', { name: 'A1', exact: true }).click();
    await page.keyboard.type(`${a1}\n`);
  }
  await expect(page.getByRole('status')).toHaveText('All changes saved');
  await page.goto('/');
  await expect(page.getByRole('link', { name, exact: true }).first()).toBeVisible();
}

async function actions(page: Page, name: string) {
  await page.getByRole('button', { name: `More actions for ${name}`, exact: true }).click();
  return page.getByRole('menu', { name: `Actions for ${name}`, exact: true });
}

test('[WORKSPACE-HOME-001] the page has search, New with its three kinds, and the Inter font', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('searchbox', { name: 'Search files' })).toBeVisible();
  const start = page.getByRole('region', { name: 'New' });
  await expect(start.getByRole('button')).toHaveCount(3);
  await expect(start.getByRole('button', { name: 'New spreadsheet' })).toBeVisible();
  await expect(start.getByRole('button', { name: 'New document' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(start.getByRole('button', { name: 'New presentation' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  // The font is the app's own, loaded: not one the browser happens to have.
  const inter = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].some(
      (font) => font.family.replaceAll('"', '') === 'Inter' && font.status === 'loaded',
    );
  });
  expect(inter).toBe(true);
});

test('[WORKSPACE-HOME-002] New spreadsheet makes and opens one; the others do nothing', async ({
  page,
}) => {
  await page.goto('/');
  const start = page.getByRole('region', { name: 'New' });
  // They are disabled (aria-disabled), and Playwright would wait for them to be enabled: a
  // person's click lands anyway, so these click without waiting. It must do nothing.
  await start.getByRole('button', { name: 'New document' }).click({ force: true });
  await start.getByRole('button', { name: 'New presentation' }).click({ force: true });
  await expect(start).toBeVisible();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toHaveCount(0);

  await start.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'File name' })).toHaveValue(
    'Untitled spreadsheet',
  );
});

test('[WORKSPACE-HOME-003] files are listed by when they were last opened, in groups', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2025-10-28T09:00:00Z') });
  await make(page, 'Old notes');
  await page.clock.setSystemTime(new Date('2026-11-25T09:00:00Z'));
  await make(page, 'Last week');
  await page.clock.setSystemTime(new Date('2026-11-28T10:00:00Z'));
  await make(page, 'This morning');

  await page.reload();
  expect(await rows(page)).toEqual([
    'Today',
    'This morning',
    'Previous 7 days',
    'Last week',
    'Earlier',
    'Old notes',
  ]);
  const row = (name: string) => files(page).getByRole('row').filter({ hasText: name });
  await expect(row('This morning')).toContainText('10:00 AM');
  await expect(row('Last week')).toContainText('Nov 25');
  await expect(row('Old notes')).toContainText('Oct 28, 2025');
  // A new spreadsheet is small: its size is in bytes.
  await expect(row('This morning')).toContainText(/\b\d+ B\b/);
  await expect(page.getByRole('button', { name: 'More actions for This morning' })).toBeVisible();
});

test('[WORKSPACE-HOME-003] a group with no files has no row', async ({ page }) => {
  await make(page, 'Only one');
  expect(await rows(page)).toEqual(['Today', 'Only one']);
});

test('[WORKSPACE-HOME-004] opening a file makes it the most recently opened', async ({ page }) => {
  // Two days before today: "Previous 7 days" (Nov 21 to 27), not "Earlier".
  await page.clock.install({ time: new Date('2026-11-26T09:00:00Z') });
  await make(page, 'Older');
  await page.clock.setSystemTime(new Date('2026-11-28T10:00:00Z'));
  await make(page, 'Newer');
  expect(await rows(page)).toEqual(['Today', 'Newer', 'Previous 7 days', 'Older']);

  await page.getByRole('link', { name: 'Older', exact: true }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
  await page.goto('/');
  expect(await rows(page)).toEqual(['Today', 'Older', 'Newer']);

  // Open, in a file's actions, does the same.
  const menu = await actions(page, 'Newer');
  await menu.getByRole('menuitem', { name: 'Open' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
  await page.goto('/');
  expect(await rows(page)).toEqual(['Today', 'Newer', 'Older']);
});

test('[WORKSPACE-HOME-005] files sort by name, A to Z, ignoring case, with no groups', async ({
  page,
}) => {
  await make(page, 'banana');
  await make(page, 'Apple');
  await make(page, 'cherry');

  await page.getByRole('button', { name: 'Sort: last opened' }).click();
  await page.getByRole('menu', { name: 'Sort' }).getByRole('menuitem', { name: 'Name' }).click();
  expect(await rows(page)).toEqual(['Apple', 'banana', 'cherry']);
  await expect(page.getByRole('button', { name: 'Sort: name' })).toBeVisible();

  await page.getByRole('button', { name: 'Sort: name' }).click();
  await page
    .getByRole('menu', { name: 'Sort' })
    .getByRole('menuitem', { name: 'Last opened' })
    .click();
  expect(await rows(page)).toEqual(['Today', 'cherry', 'Apple', 'banana']);
});

test('[WORKSPACE-HOME-006] search lists the files whose names contain what is typed', async ({
  page,
}) => {
  await make(page, 'Banana bread');
  await make(page, 'Apple pie');
  await make(page, 'Cherry tart');
  const search = page.getByRole('searchbox', { name: 'Search files' });

  await search.fill('AN');
  await expect(page.getByRole('link', { name: 'Banana bread' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Apple pie' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Cherry tart' })).toHaveCount(0);

  await search.fill('zzz');
  await expect(page.getByText('No files match')).toBeVisible();

  await search.fill('');
  for (const name of ['Banana bread', 'Apple pie', 'Cherry tart']) {
    await expect(page.getByRole('link', { name })).toBeVisible();
  }
});

test('[WORKSPACE-HOME-007] grid view shows tiles, and is still chosen after a reload', async ({
  page,
}) => {
  await make(page, 'First', 'one');
  await make(page, 'Second');
  await expect(page.getByRole('button', { name: 'List view' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('button', { name: 'Grid view' }).click();
  await expect(page.getByRole('button', { name: 'Grid view' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'List view' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  const tiles = page.getByRole('list', { name: 'Files' }).getByRole('listitem');
  await expect(tiles).toHaveCount(2);
  await expect(tiles.first()).toContainText('Second');
  await expect(
    tiles.first().getByRole('button', { name: 'More actions for Second' }),
  ).toBeVisible();

  await page.reload();
  await expect(page.getByRole('list', { name: 'Files' }).getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Grid view' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('link', { name: 'First', exact: true }).click();
  await expect(page.getByRole('gridcell', { name: 'A1', exact: true })).toHaveText('one');
});

test("[WORKSPACE-HOME-008] a file's actions are Open, Rename, Make a copy and Delete", async ({
  page,
}) => {
  await make(page, 'Budget');
  const menu = await actions(page, 'Budget');
  // These four, in this order; spec/workspace/files.md adds Download before Delete.
  const items = (await menu.getByRole('menuitem').allInnerTexts()).map((t) => t.trim());
  expect(items.filter((t) => ['Open', 'Rename', 'Make a copy', 'Delete'].includes(t))).toEqual([
    'Open',
    'Rename',
    'Make a copy',
    'Delete',
  ]);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  await actions(page, 'Budget');
  await page.getByRole('searchbox', { name: 'Search files' }).click();
  await expect(page.getByRole('menu', { name: 'Actions for Budget' })).toHaveCount(0);
});

test('[WORKSPACE-HOME-009] renaming keeps what Enter keeps, and nothing else', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-27T09:00:00Z') });
  await make(page, 'Budget');
  await page.clock.setSystemTime(new Date('2026-11-28T10:00:00Z'));
  await make(page, 'Newer');

  let menu = await actions(page, 'Budget');
  await menu.getByRole('menuitem', { name: 'Rename' }).click();
  const box = files(page).getByRole('textbox', { name: 'File name' });
  await expect(box).toHaveValue('Budget');
  await expect(box).toHaveJSProperty('selectionStart', 0);
  await expect(box).toHaveJSProperty('selectionEnd', 'Budget'.length);
  await box.fill('Plan');
  await box.press('Enter');
  await expect(page.getByRole('link', { name: 'Plan', exact: true })).toBeVisible();
  // Renaming is not opening: Newer is still the most recently opened.
  expect(await rows(page)).toEqual(['Today', 'Newer', 'Previous 7 days', 'Plan']);

  menu = await actions(page, 'Plan');
  await menu.getByRole('menuitem', { name: 'Rename' }).click();
  await files(page).getByRole('textbox', { name: 'File name' }).fill('Other');
  await files(page).getByRole('textbox', { name: 'File name' }).press('Escape');
  await expect(page.getByRole('link', { name: 'Plan', exact: true })).toBeVisible();

  menu = await actions(page, 'Plan');
  await menu.getByRole('menuitem', { name: 'Rename' }).click();
  await files(page).getByRole('textbox', { name: 'File name' }).fill('   ');
  await files(page).getByRole('textbox', { name: 'File name' }).press('Enter');
  await expect(page.getByRole('link', { name: 'Plan', exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('link', { name: 'Plan', exact: true })).toBeVisible();
});

test('[WORKSPACE-HOME-010] Make a copy makes "Copy of" with the same content, unopened', async ({
  page,
}) => {
  await make(page, 'Budget', 'hello');
  const menu = await actions(page, 'Budget');
  await menu.getByRole('menuitem', { name: 'Make a copy' }).click();

  await expect(page.getByRole('link', { name: 'Copy of Budget', exact: true })).toBeVisible();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toHaveCount(0);
  expect(await rows(page)).toEqual(['Today', 'Copy of Budget', 'Budget']);

  await page.getByRole('link', { name: 'Copy of Budget', exact: true }).click();
  await expect(page.getByRole('gridcell', { name: 'A1', exact: true })).toHaveText('hello');
});

test('[WORKSPACE-HOME-011] Delete asks in the page, and Cancel keeps the file', async ({
  page,
}) => {
  noBrowserDialogs(page);
  await make(page, 'Budget');
  await make(page, 'Keep me');

  let menu = await actions(page, 'Budget');
  await menu.getByRole('menuitem', { name: 'Delete' }).click();
  let dialog = page.getByRole('dialog', { name: 'Delete Budget?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Budget', exact: true })).toBeVisible();

  menu = await actions(page, 'Budget');
  await menu.getByRole('menuitem', { name: 'Delete' }).click();
  dialog = page.getByRole('dialog', { name: 'Delete Budget?' });
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('link', { name: 'Budget', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Keep me', exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('link', { name: 'Budget', exact: true })).toHaveCount(0);
});

test('[WORKSPACE-HOME-012] with no files, the page says so, and New is there', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('No files yet')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'New' }).getByRole('button', { name: 'New spreadsheet' }),
  ).toBeVisible();
});

test('[WORKSPACE-HOME-013] a file the app kept before this change is listed and opens', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-11-28T10:00:00Z') });
  // The browser holds the database as the app before this change left it, before the app has
  // run: made on a page of the app's origin that is not the app (its web manifest), at version 1.
  await page.goto('/manifest.webmanifest');
  await page.evaluate(async () => {
    const changed = Date.UTC(2025, 9, 28, 9, 0);
    const content = JSON.stringify({
      format: 'usual-office/workbook',
      version: 1,
      sheets: [{ id: 'sheet-1', name: 'Sheet1', cells: [{ row: 0, col: 0, input: 'kept' }] }],
    });
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('usual-office', 1);
      request.addEventListener('upgradeneeded', () =>
        request.result.createObjectStore('files', { keyPath: 'id' }),
      );
      request.addEventListener('success', () => resolve(request.result));
      request.addEventListener('error', () => reject(request.error));
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').put({
        id: 'from-before',
        kind: 'sheet',
        name: 'From before',
        createdAt: changed,
        updatedAt: changed,
        content,
      });
      tx.addEventListener('complete', () => resolve());
      tx.addEventListener('error', () => reject(tx.error));
    });
    db.close();
  });

  // The app opens it, and upgrades it.
  await page.goto('/');
  expect(await rows(page)).toEqual(['Earlier', 'From before']);
  await expect(files(page).getByRole('row').filter({ hasText: 'From before' })).toContainText(
    'Oct 28, 2025',
  );
  await page.getByRole('link', { name: 'From before', exact: true }).click();
  await expect(page.getByRole('gridcell', { name: 'A1', exact: true })).toHaveText('kept');
});
