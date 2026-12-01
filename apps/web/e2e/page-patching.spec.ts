// A page's elements changed in place (spec/pages/editing.md, PAGES-EDIT-004): a change to their
// attributes or text does not start the page again; another change does.

import { expect, type Page, test } from '@playwright/test';

async function newPage(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page
    .getByRole('menu', { name: 'Add' })
    .getByRole('menuitem', { name: 'HTML artifact' })
    .click();
  await page
    .getByRole('region', { name: 'Page Page1' })
    .getByRole('button', { name: 'Edit HTML' })
    .click();
}

async function apply(page: Page, html: string) {
  const code = page.getByRole('complementary', { name: 'Code' });
  await code.getByRole('textbox', { name: 'Page HTML' }).fill(html);
  await code.getByRole('button', { name: 'Apply' }).click();
}

// A script that says when the page started: the same number means it was not started again.
const stamp = `<p data-uid="u9" id="n"></p><script>document.getElementById('n').textContent = String(Math.random());</script>`;

test('[PAGES-EDIT-004] attributes and text change in the running page; anything else starts it again', async ({
  page,
}) => {
  await newPage(page);
  await apply(page, `<h1 data-uid="u1">Hello</h1>${stamp}`);
  const frame = page.frameLocator('iframe[title="Page1"]');
  await expect(frame.getByRole('heading')).toHaveText('Hello');
  const started = await frame.locator('#n').textContent();

  await apply(page, `<h1 data-uid="u1" style="color: rgb(200, 87, 27)">Hello there</h1>${stamp}`);
  await expect(frame.getByRole('heading')).toHaveText('Hello there');
  await expect(frame.getByRole('heading')).toHaveCSS('color', 'rgb(200, 87, 27)');
  await expect(frame.locator('#n')).toHaveText(started ?? '');

  // Undone the same way.
  await page.getByRole('button', { name: 'Close code' }).click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(frame.getByRole('heading')).toHaveText('Hello');
  await expect(frame.locator('#n')).toHaveText(started ?? '');
  await page.getByRole('tab', { name: 'Code', exact: true }).click();
  await page.getByRole('button', { name: 'Edit HTML', exact: true }).click();

  // An element added: the page starts again.
  await apply(page, `<h1 data-uid="u1">Hello</h1><h2>More</h2>${stamp}`);
  await expect(frame.getByRole('heading', { name: 'More' })).toBeVisible();
  await expect(frame.locator('#n')).not.toHaveText(started ?? '');
});
