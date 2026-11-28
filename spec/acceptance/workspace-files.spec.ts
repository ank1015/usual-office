// The acceptance tests of spec/workspace/files.md.

import { readFileSync } from 'node:fs';

import { type Download, expect, type Page, test } from '@playwright/test';

test.use({ locale: 'en-US', timezoneId: 'UTC' });

type Given = { name: string; mimeType: string; buffer: Buffer };

function given(name: string, content: string | Buffer): Given {
  return {
    name,
    mimeType: 'application/octet-stream',
    buffer: typeof content === 'string' ? Buffer.from(content) : content,
  };
}

async function upload(page: Page, ...files: Given[]) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await (await chooser).setFiles(files);
}

function link(page: Page, name: string) {
  return page.getByRole('link', { name, exact: true });
}

async function bytesOf(download: Download): Promise<Buffer> {
  return readFileSync(await download.path());
}

async function makeSpreadsheet(page: Page, name: string, a1: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
  await page.getByRole('textbox', { name: 'File name' }).fill(name);
  await page.getByRole('textbox', { name: 'File name' }).press('Enter');
  await page.getByRole('gridcell', { name: 'A1', exact: true }).click();
  await page.keyboard.type(`${a1}\n`);
  await expect(page.getByRole('status')).toHaveText('All changes saved');
  await page.goto('/');
}

async function chooseKind(page: Page, current: string, kind: string) {
  await page.getByRole('button', { name: `Kind: ${current}` }).click();
  await page.getByRole('menu', { name: 'Kind' }).getByRole('menuitem', { name: kind }).click();
}

test('[WORKSPACE-FILES-001] uploaded files are added, said, and kept', async ({ page }) => {
  await page.goto('/');
  await upload(page, given('notes.txt', 'some notes'));
  await expect(page.getByRole('status')).toHaveText('Uploaded notes.txt');
  await expect(link(page, 'notes.txt')).toBeVisible();

  await upload(page, given('Q3 sales.xlsx', 'xlsx bytes'), given('plan.pdf', 'pdf bytes'));
  await expect(page.getByRole('status')).toHaveText('2 files uploaded');

  await page.reload();
  for (const name of ['notes.txt', 'Q3 sales.xlsx', 'plan.pdf']) {
    await expect(link(page, name)).toBeVisible();
  }
});

test('[WORKSPACE-FILES-002] files dropped on the page are uploaded', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Upload', exact: true })).toBeVisible();
  // Drag events, fired where a person's pointer would be: the middle of the page.
  const drag = (event: 'dragenter' | 'dragover' | 'dragleave' | 'drop') =>
    page.evaluate((type) => {
      const data = new DataTransfer();
      data.items.add(new File(['dropped'], 'dropped.txt', { type: 'text/plain' }));
      const target = document.elementFromPoint(innerWidth / 2, innerHeight / 2) ?? document.body;
      target.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }),
      );
    }, event);

  await drag('dragenter');
  await drag('dragover');
  await expect(page.getByText('Drop to upload')).toBeVisible();
  await drag('dragleave');
  await expect(page.getByText('Drop to upload')).toBeHidden();

  await drag('dragenter');
  await drag('dragover');
  await drag('drop');
  await expect(page.getByText('Drop to upload')).toBeHidden();
  await expect(link(page, 'dropped.txt')).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Uploaded dropped.txt');
});

test('[WORKSPACE-FILES-003] [WORKSPACE-FILES-004] the kind filter lists one kind', async ({
  page,
}) => {
  await makeSpreadsheet(page, 'Made here', 'x');
  await upload(
    page,
    given('a.xlsx', 'a'),
    given('b.docx', 'b'),
    given('c.pptx', 'c'),
    given('d.zip', 'd'),
    given('E.CSV', 'e'),
  );
  const all = ['Made here', 'a.xlsx', 'b.docx', 'c.pptx', 'd.zip', 'E.CSV'];
  const listed = async (names: string[]) => {
    for (const name of all) {
      await expect(link(page, name)).toHaveCount(names.includes(name) ? 1 : 0);
    }
  };
  await listed(all);

  await chooseKind(page, 'all', 'Spreadsheets');
  await listed(['Made here', 'a.xlsx', 'E.CSV']);
  await expect(page.getByRole('button', { name: 'Kind: spreadsheets' })).toBeVisible();

  // With searching too: what both leave.
  await page.getByRole('searchbox', { name: 'Search files' }).fill('a');
  await listed(['Made here', 'a.xlsx']);
  await page.getByRole('searchbox', { name: 'Search files' }).fill('');

  await chooseKind(page, 'spreadsheets', 'Documents');
  await listed(['b.docx']);
  await chooseKind(page, 'documents', 'Presentations');
  await listed(['c.pptx']);
  await chooseKind(page, 'presentations', 'Other files');
  await listed(['d.zip']);
  await chooseKind(page, 'other files', 'All kinds');
  await listed(all);
});

test('[WORKSPACE-FILES-005] [WORKSPACE-FILES-007] a spreadsheet downloads as .usheet, and uploads back', async ({
  page,
}) => {
  await makeSpreadsheet(page, 'Budget', 'hello');
  await page.getByRole('button', { name: 'More actions for Budget', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page
    .getByRole('menu', { name: 'Actions for Budget' })
    .getByRole('menuitem', { name: 'Download' })
    .click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('Budget.usheet');
  const bytes = await bytesOf(download);
  expect(JSON.parse(bytes.toString('utf8'))).toMatchObject({ format: 'usual-office/workbook' });

  // The same file, uploaded under another name, is a spreadsheet named without .usheet.
  await upload(page, given('Imported.usheet', bytes));
  await expect(link(page, 'Imported')).toBeVisible();
  await link(page, 'Imported').click();
  await expect(page.getByRole('gridcell', { name: 'A1', exact: true })).toHaveText('hello');
});

test('[WORKSPACE-FILES-005] a .usheet the app cannot read is kept, not lost', async ({ page }) => {
  await page.goto('/');
  await upload(page, given('broken.usheet', 'this is not a workbook'));
  await expect(link(page, 'broken.usheet')).toBeVisible();
  await link(page, 'broken.usheet').click();
  await expect(page.getByText("broken.usheet can't be opened yet")).toBeVisible();
});

test("[WORKSPACE-FILES-006] [WORKSPACE-FILES-007] a file that can't be opened yet downloads as it was", async ({
  page,
}) => {
  await page.goto('/');
  const bytes = Buffer.from([0, 1, 2, 3, 250, 251, 252, 253]);
  await upload(page, given('Offer letter.docx', bytes), given('Q3 sales.xlsx', 'xlsx'));

  await link(page, 'Offer letter.docx').click();
  await expect(page.getByText("Offer letter.docx can't be opened yet")).toBeVisible();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('Offer letter.docx');
  expect((await bytesOf(download)).equals(bytes)).toBe(true);

  await page.getByRole('link', { name: 'Back to files' }).click();
  await expect(page.getByRole('searchbox', { name: 'Search files' })).toBeVisible();

  // A spreadsheet in another format cannot be opened yet either.
  await link(page, 'Q3 sales.xlsx').click();
  await expect(page.getByText("Q3 sales.xlsx can't be opened yet")).toBeVisible();
});

test('[WORKSPACE-FILES-008] an uploaded file has its size, and copies with its bytes', async ({
  page,
}) => {
  await page.goto('/');
  // 3000 bytes: 2.9 KB, shown in whole KB (spec/workspace/home.md, WORKSPACE-HOME-003).
  const bytes = Buffer.alloc(3000, 7);
  await upload(page, given('notes.txt', bytes));
  await expect(
    page.getByRole('table', { name: 'Files' }).getByRole('row').filter({ hasText: 'notes.txt' }),
  ).toContainText('3 KB');

  await page.getByRole('button', { name: 'More actions for notes.txt', exact: true }).click();
  await page
    .getByRole('menu', { name: 'Actions for notes.txt' })
    .getByRole('menuitem', { name: 'Make a copy' })
    .click();
  await expect(link(page, 'Copy of notes.txt')).toBeVisible();

  await page.reload();
  await page
    .getByRole('button', { name: 'More actions for Copy of notes.txt', exact: true })
    .click();
  const downloading = page.waitForEvent('download');
  await page
    .getByRole('menu', { name: 'Actions for Copy of notes.txt' })
    .getByRole('menuitem', { name: 'Download' })
    .click();
  expect((await bytesOf(await downloading)).equals(bytes)).toBe(true);
});
