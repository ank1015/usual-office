import { expect, type Page, test } from '@playwright/test';
import { newDocument, paragraphs, shared, text } from './doc-fixtures.ts';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function choose(page: Page, menu: string, name: string) {
  await button(page, menu).click();
  await page.getByRole('menuitemradio', { name, exact: true }).click();
}
test('[DOCS-COMMENT-002] comment on the word at the caret, reply and resolve in the pane', async ({
  page,
}) => {
  await newDocument(page);
  await page.keyboard.insertText('Some writing');
  await page.keyboard.press('ControlOrMeta+Alt+m');
  const card = page.getByRole('dialog', { name: 'Comment' });
  await card.getByRole('textbox', { name: 'Comment' }).fill('Keep this word?');
  await card.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(card).toContainText('Keep this word?');
  await page.getByRole('tab', { name: 'Review' }).click();
  await button(page, 'Show Comments').click();
  const threads = page.getByRole('list', { name: 'Comment threads' });
  await expect(threads).toContainText('writing');
  await threads.getByRole('textbox', { name: 'Reply' }).fill('Yes');
  await threads.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(threads).toContainText('Yes');
  await threads.getByRole('button', { name: 'Resolve thread' }).click();
  await expect(threads).toHaveCount(0);
});

test('[DOCS-SUGGEST-004] Viewing preserves text and undo while Suggesting tracks typing', async ({
  page,
}) => {
  await newDocument(page);
  await page.keyboard.insertText('first');
  await choose(page, 'Editing', 'Viewing');
  await text(page).press('End');
  await page.keyboard.type('wrong');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(paragraphs(page)).toHaveText(['first']);
  await choose(page, 'Viewing', 'Suggesting');
  await text(page).press('End');
  await page.keyboard.insertText(' draft');
  await expect(page.getByText('Inserted: draft', { exact: true })).toBeVisible();
});

test('[DOCS-SUGGEST-005] markup and review of deleted text, including undo', async ({ page }) => {
  await newDocument(page);
  await page.keyboard.insertText('two');
  await choose(page, 'Editing', 'Suggesting');
  await text(page).press('End');
  await page.keyboard.press('Backspace');
  await expect(paragraphs(page)).toHaveText(['two']);
  await expect(page.getByText('Deleted: o', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Review' }).click();
  await page.getByRole('combobox', { name: 'Markup view' }).selectOption('Simple Markup');
  await expect(paragraphs(page)).toHaveText(['tw'], { useInnerText: true });
  await page.getByRole('combobox', { name: 'Markup view' }).selectOption('All Markup');
  const tracking = page.getByRole('group', { name: 'Tracking', exact: true });
  await tracking.getByRole('button', { name: 'Next', exact: true }).click();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('o');
  await tracking.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(paragraphs(page)).toHaveText(['tw']);
  await text(page).press('ControlOrMeta+z');
  await expect(page.getByText('Deleted: o', { exact: true })).toBeVisible();
});
test.describe('shared review', () => {
  test.use({ baseURL: `http://localhost:${Number(process.env['PREVIEW_PORT'] ?? 4173) + 1}` });
  test('[DOCS-SUGGEST-005] a guest suggests and the owner accepts', async ({ page, browser }) => {
    const { guest, context } = await shared(page, browser, 'original');
    await choose(guest, 'Editing', 'Suggesting');
    await text(guest).press('End');
    await guest.keyboard.insertText(' addition');
    const card = page.getByRole('article', { name: 'Suggestion' });
    await expect(card).toContainText('Robin');
    await expect(button(page, 'Editing')).toBeVisible();
    await card.getByRole('button', { name: 'Accept', exact: true }).click();
    for (const copy of [page, guest]) {
      await expect(paragraphs(copy)).toHaveText(['original addition']);
      await expect(copy.getByRole('article', { name: 'Suggestion' })).toHaveCount(0);
    }
    await context.close();
  });
});
