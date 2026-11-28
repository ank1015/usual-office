import { expect, type Page, test } from '@playwright/test';

async function newSpreadsheet(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
}

function cell(page: Page, address: string) {
  return page.getByRole('gridcell', { name: address, exact: true });
}

async function saved(page: Page) {
  await expect(page.getByRole('status')).toHaveText('All changes saved');
}

test('what is typed goes into the cells, as fast as it is typed', async ({ page }) => {
  await newSpreadsheet(page);
  // No waiting between keys: an agent, or a quick typist, types like this.
  await page.keyboard.type('Item');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Cost\n');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('Rent');
  await page.keyboard.press('Tab');
  await page.keyboard.type('1200\ntrue\n');

  await expect(cell(page, 'A1')).toHaveText('Item');
  await expect(cell(page, 'B1')).toHaveText('Cost');
  await expect(cell(page, 'A2')).toHaveText('Rent');
  await expect(cell(page, 'B2')).toHaveText('1200');
  await expect(cell(page, 'B3')).toHaveText('TRUE');
});

test('a spreadsheet is still there after a reload', async ({ page }) => {
  await newSpreadsheet(page);
  await page.getByRole('textbox', { name: 'File name' }).fill('Budget');
  await page.keyboard.press('Enter');
  await cell(page, 'C4').click();
  await page.keyboard.type('42\n');
  await saved(page);

  await page.reload();
  await expect(cell(page, 'C4')).toHaveText('42');
  await expect(page.getByRole('textbox', { name: 'File name' })).toHaveValue('Budget');

  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Budget' })).toBeVisible();
});

test('editing a cell keeps or drops what was typed', async ({ page }) => {
  await newSpreadsheet(page);
  await page.keyboard.type('first\n');
  await page.keyboard.press('ArrowUp');

  // Escape drops the edit.
  await page.keyboard.type('second');
  await page.keyboard.press('Escape');
  await expect(cell(page, 'A1')).toHaveText('first');

  // Enter on a cell edits what it has.
  await page.keyboard.press('Enter');
  await page.keyboard.type(' and more\n');
  await expect(cell(page, 'A1')).toHaveText('first and more');

  // Delete empties it.
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Delete');
  await expect(cell(page, 'A1')).toHaveText('');
  await expect(page.getByRole('textbox', { name: 'Cell input' })).toHaveValue('');
});

test('a file can be deleted from the workspace', async ({ page }) => {
  await newSpreadsheet(page);
  await page.getByRole('textbox', { name: 'File name' }).fill('To delete');
  await page.keyboard.press('Enter');
  await saved(page);
  await page.goto('/');

  await page.getByRole('button', { name: 'More actions for To delete' }).click();
  await page
    .getByRole('menu', { name: 'Actions for To delete' })
    .getByRole('menuitem', { name: 'Delete' })
    .click();
  await page
    .getByRole('dialog', { name: 'Delete To delete?' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(page.getByRole('link', { name: 'To delete' })).toHaveCount(0);
});

test('leaving a sheet name edit by clicking another tab opens that sheet', async ({ page }) => {
  await newSpreadsheet(page);
  const tabs = page.getByRole('tablist', { name: 'Sheets' });
  await tabs.getByRole('button', { name: 'Add sheet' }).click();
  await tabs.getByRole('tab', { name: 'Sheet1' }).dblclick();
  const name = tabs.getByRole('textbox', { name: 'Sheet name' });
  // Typing replaces the selected name; clicking away keeps the changed name.
  await page.keyboard.type('sHeEt1');
  await expect(name).toHaveValue('sHeEt1');
  await tabs.getByRole('tab', { name: 'Sheet2' }).click();
  await expect(tabs.getByRole('tab')).toHaveText(['sHeEt1', 'Sheet2']);
  await expect(tabs.getByRole('tab', { name: 'Sheet2' })).toHaveAttribute('aria-selected', 'true');

  await tabs.getByRole('button', { name: 'Add sheet' }).click();
  await expect(tabs.getByRole('tab')).toHaveText(['sHeEt1', 'Sheet2', 'Sheet3']);
});

test('adding a sheet while leaving an invalid rename still shows the refusal', async ({ page }) => {
  await newSpreadsheet(page);
  const tabs = page.getByRole('tablist', { name: 'Sheets' });
  await tabs.getByRole('tab', { name: 'Sheet1' }).dblclick();
  await tabs.getByRole('textbox', { name: 'Sheet name' }).fill('a/b');
  await tabs.getByRole('button', { name: 'Add sheet' }).click();

  await expect(tabs.getByRole('tab')).toHaveText(['Sheet1', 'Sheet2']);
  await expect(tabs.getByRole('tab', { name: 'Sheet2' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('alert')).toContainText('"a/b" is not a sheet name: it has one of');
});

test('adding a sheet keeps its selected tab and Add sheet in view on a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await newSpreadsheet(page);
  const tabs = page.getByRole('tablist', { name: 'Sheets' });
  const add = tabs.getByRole('button', { name: 'Add sheet' });
  for (let n = 2; n <= 4; n++) await add.click();
  await add.scrollIntoViewIfNeeded();
  await add.click();

  const added = tabs.getByRole('tab', { name: 'Sheet5', selected: true });
  await expect(added).toBeInViewport({ ratio: 1 });
  await expect(add).toBeInViewport({ ratio: 1 });
});

test('the next cell save retries a title that did not reach storage', async ({ page }) => {
  await newSpreadsheet(page);
  await page.evaluate(() => {
    const prototype = IDBObjectStore.prototype;
    const original = prototype.put;
    prototype.put = function (value: unknown, key?: IDBValidKey) {
      const request = original.call(this, value, key);
      if (
        typeof value === 'object' &&
        value !== null &&
        'name' in value &&
        value.name === 'Keep this title'
      ) {
        prototype.put = original;
        this.transaction.abort();
      }
      return request;
    };
  });
  const title = page.getByRole('textbox', { name: 'File name' });
  await title.fill('Keep this title');
  await title.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Not saved');
  await cell(page, 'A1').click();
  await page.keyboard.type('keep this cell\n');
  await saved(page);
  await page.reload();
  await expect(title).toHaveValue('Keep this title');
  await expect(cell(page, 'A1')).toHaveText('keep this cell');
});
