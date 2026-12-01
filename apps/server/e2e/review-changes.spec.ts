// Show Changes and Version History of a file on the server, in the app served by the real Worker
// (`wrangler dev`): its room, its versions and live editing are the server's. Its history
// (GET /api/files/:id/history) is a made-up one, served here, so that what the pane shows of
// every kind of change, page by page, is known.

import type { HistoryEntry, HistoryPage, SummaryItem } from '@usual-office/core/history';
import { type Browser, expect, type Page, type Route, test } from '@playwright/test';

test.use({ viewport: { width: 1512, height: 806 } });

/** Signs in through the dialog, with the code the test hook gives. */
async function signIn(page: Page, email: string) {
  await page.getByRole('button', { name: 'Sign in' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign in' });
  await dialog.getByRole('textbox', { name: 'Email' }).fill(email);
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/auth/start')),
    dialog.getByRole('button', { name: 'Next' }).click(),
  ]);
  const { code } = (await response.json()) as { code: string };
  const enter = page.getByRole('dialog', { name: 'Enter code' });
  await enter.getByRole('textbox', { name: /^Code sent to/ }).fill(code);
  await enter.getByRole('button', { name: 'Sign in' }).click();
  await expect(enter).toBeHidden();
}

function cell(page: Page, address: string) {
  return page.getByRole('gridcell', { name: address, exact: true });
}

async function goTo(page: Page, address: string) {
  await page.getByRole('textbox', { name: 'Name box' }).fill(address);
  await page.keyboard.press('Enter');
}

async function saved(page: Page) {
  await expect(page.getByRole('status').first()).toHaveText('All changes saved');
}

async function newPage(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1512, height: 806 } });
  return { context, page: await context.newPage() };
}

/** A new spreadsheet with "Start" in A1, backed up on signing in, and open again. */
async function serverFile(page: Page, email: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
  await page.keyboard.type('Start\n');
  await saved(page);
  await page.getByRole('link', { name: 'Back to the workspace' }).click();
  await signIn(page, email);
  const backup = page.getByRole('dialog', { name: 'Back up your files' });
  await backup.getByRole('button', { name: 'Back up' }).click();
  await expect(backup).toBeHidden();
  await page.getByRole('link', { name: 'Untitled spreadsheet' }).click();
  await expect(cell(page, 'A1')).toHaveText('Start');
}

/** Finds a command with the search box and runs it, as anyone can, viewers too. */
async function run(page: Page, command: string) {
  await page.keyboard.press('Alt+KeyQ');
  const search = page.getByRole('combobox', { name: 'Search for tools, help, and more' });
  await search.fill(command);
  await expect(
    page
      .getByRole('listbox', { name: 'Search results' })
      .getByRole('group', { name: 'Actions' })
      .getByRole('option')
      .first(),
  ).toHaveAccessibleName(command);
  await page.keyboard.press('Enter');
}

/** Opens Show Changes (Review › Changes and History › Show Changes). */
async function showChanges(page: Page) {
  await run(page, 'Show Changes');
  await expect(changesPane(page)).toBeVisible();
}

function changesPane(page: Page) {
  return page.getByRole('complementary', { name: 'Changes' });
}

/** Scrolls the pane to its end, with the mouse wheel. */
async function scrollToEnd(page: Page) {
  await cards(page).last().hover();
  await page.mouse.wheel(0, 2000);
}

function cards(page: Page) {
  return changesPane(page).getByRole('list', { name: 'Changes' }).getByRole('listitem');
}

const SHEET = 'sheet-1';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** A made-up history, served for every file, and the queries it was asked. */
function fakeHistory(owner: string) {
  const sam = { id: 'acct-owner', name: owner };
  const robin = { id: 'guest:robin', name: 'Robin' };
  const claude = { id: 'agent:c1', name: `Claude (for ${owner})` };
  const now = Date.now();
  const entries: HistoryEntry[] = [];
  for (let seq = 1; seq <= 119; seq++) {
    const author = seq % 3 === 0 ? robin : seq % 5 === 0 ? claude : sam;
    // The first ten, a month and more ago.
    const at = seq <= 10 ? now - 40 * DAY : now - (130 - seq) * MINUTE;
    const items: SummaryItem[] =
      seq % 4 === 0
        ? [{ kind: 'other', sheet: SHEET, sheetName: 'Sheet1', text: `Merged A${seq}:C${seq}` }]
        : [
            {
              kind: 'cells',
              sheet: SHEET,
              sheetName: 'Sheet1',
              range: `B${seq}`,
              count: 1,
              cells: [
                {
                  address: `B${seq}`,
                  before: { input: '', display: '' },
                  after: { input: `value ${seq}`, display: `value ${seq}` },
                },
              ],
            },
          ];
    entries.unshift({ seq, id: `e${seq}`, at, author, items });
  }
  entries.unshift({
    seq: 120,
    id: 'e120',
    at: now - MINUTE,
    author: claude,
    items: [
      {
        kind: 'cells',
        sheet: SHEET,
        sheetName: 'Sheet1',
        range: 'B2:D9',
        count: 25,
        cells: Array.from({ length: 20 }, (_, i) => ({
          address: `B${i + 2}`,
          before: { input: String(i), display: String(i) },
          after: { input: `=${i}*2`, display: String(i * 2) },
        })),
      },
    ],
  });
  const state = { entries, asked: [] as URLSearchParams[], status: 200 };
  const serve = async (route: Route) => {
    const url = new URL(route.request().url());
    const params = url.searchParams;
    state.asked.push(params);
    if (state.status !== 200) {
      return route.fulfill({ status: state.status, json: { error: 'signed_out' } });
    }
    const before = Number(params.get('before') ?? Infinity);
    const limit = Number(params.get('limit') ?? 50);
    const sheet = params.get('sheet');
    const range = params.get('range');
    const matching = state.entries.filter(
      (e) =>
        e.seq < before &&
        (sheet === null || e.items.some((i) => i.sheet === sheet)) &&
        (range === null || e.items.some((i) => i.kind === 'cells' && i.range === range)),
    );
    const page: HistoryPage = {
      head: state.entries[0]?.seq ?? 0,
      entries: matching.slice(0, limit),
      more: matching.length > limit,
    };
    return route.fulfill({ json: page });
  };
  return { state, serve, sam, robin, claude };
}

test('Show Changes lists the changes newest first, page by page, filtered, and live', async ({
  page,
}) => {
  const email = `changes-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const history = fakeHistory(email);
  await page.route('**/api/files/*/history*', history.serve);
  await serverFile(page, email);
  await showChanges(page);

  const pane = changesPane(page);
  await expect(pane.getByRole('heading', { name: 'Changes' })).toBeVisible();
  await expect(pane.getByRole('button', { name: 'More options' })).toBeVisible();
  await expect(pane.getByRole('button', { name: 'Filter changes' })).toBeVisible();
  await expect(pane).toContainText('This workbook');

  // The newest: an agent's edit of many cells, each new value and old, then how many more.
  const newest = cards(page).first();
  await expect(newest).toContainText(`Claude (for ${email})`);
  await expect(newest).toContainText('Edited Sheet1 B2:D9');
  await expect(newest.locator('[data-value="new"]').first()).toHaveText('0');
  await expect(newest.locator('[data-value="new"]').nth(3)).toHaveText('6');
  await expect(newest.locator('[data-value="old"]').nth(3)).toHaveText('3');
  await expect(newest).toContainText('and 5 more cells');
  // Then a merge in words, the sheet and range bold.
  await expect(cards(page).nth(4)).toContainText('Merged Sheet1 A116:C116');
  await expect(cards(page).nth(4).locator('strong')).toHaveText(['Sheet1', 'A116:C116']);
  await expect(cards(page).nth(1)).toContainText('Edited Sheet1 B119');
  await expect(cards(page)).toHaveCount(50);
  expect(history.state.asked[0]?.get('limit')).toBe('50');

  // More as it scrolls, until there are no more.
  await scrollToEnd(page);
  await expect(cards(page)).toHaveCount(100);
  await scrollToEnd(page);
  await expect(cards(page)).toHaveCount(120);
  await expect(pane).toContainText("We didn't find any more changes.");
  expect(history.state.asked.map((p) => p.get('before'))).toEqual([null, '71', '21']);

  // A card selects where its change was.
  await cards(page).first().click();
  await expect(cell(page, 'D9')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('textbox', { name: 'Name box' })).toHaveValue('B2:D9');

  // Filtered by sheet: asked of the server.
  const filter = async (...path: string[]) => {
    await pane.getByRole('button', { name: 'Filter changes' }).click();
    for (const name of path) {
      await page
        .locator('[popover]:popover-open')
        .last()
        .getByRole('menuitem', { name, exact: true })
        .or(
          page
            .locator('[popover]:popover-open')
            .last()
            .getByRole('menuitemradio', { name, exact: true }),
        )
        .click();
    }
  };
  await filter('Sheet', 'Sheet1');
  await expect(pane.locator('.x-changes-scope')).toHaveText('Sheet1');
  await expect.poll(() => history.state.asked.at(-1)?.get('sheet')).toBe(SHEET);
  await expect(cards(page)).toHaveCount(50);

  // A range typed in Range ›, on the sheet open.
  await pane.getByRole('button', { name: 'Filter changes' }).click();
  await page.getByRole('menuitem', { name: 'Range', exact: true }).click();
  await page.getByRole('textbox', { name: 'Range' }).fill('B2:D9');
  await page.keyboard.press('Enter');
  await expect(pane.locator('.x-changes-scope')).toHaveText('Sheet1!B2:D9');
  await expect.poll(() => history.state.asked.at(-1)?.get('range')).toBe('B2:D9');
  await expect(cards(page)).toHaveCount(1);
  await expect(pane).toContainText("We didn't find any more changes.");

  // Clear all: the workbook again. Then editors, agents and the date choose among those fetched.
  await pane.getByRole('button', { name: 'Filter changes' }).click();
  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(pane.locator('.x-changes-scope')).toHaveText('This workbook');
  await expect(cards(page)).toHaveCount(50);
  await filter('Edited by agents');
  for (const card of await cards(page).all()) await expect(card).toContainText('Claude (for');
  await filter('Edited by agents');
  // An editor's item keeps the menu open, to choose more: Escape closes it, a level at a time.
  const closeMenus = async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('[popover]:popover-open')).toHaveCount(0);
  };
  await filter('Editor', 'Robin');
  await closeMenus();
  await expect(cards(page).first()).toContainText('Robin');
  for (const card of await cards(page).all()) await expect(card).toContainText('Robin');
  await filter('Editor', 'Robin');
  await closeMenus();
  await filter('Date', 'Last 7 days');
  // Every change but the ten of a month ago, fetched until one older than the week came.
  await expect(cards(page)).toHaveCount(50);
  await scrollToEnd(page);
  await expect(cards(page)).toHaveCount(100);
  await scrollToEnd(page);
  await expect(cards(page)).toHaveCount(110);
  await expect(pane).toContainText("We didn't find any more changes.");
  await filter('Date', 'Any time');

  // Live: a change placed while it is open comes on top, fetched once the room placed it.
  history.state.entries.unshift({
    seq: 121,
    id: 'e121',
    at: Date.now(),
    author: history.sam,
    items: [
      {
        kind: 'cells',
        sheet: SHEET,
        sheetName: 'Sheet1',
        range: 'C5',
        count: 1,
        cells: [
          {
            address: 'C5',
            before: { input: '', display: '' },
            after: { input: 'live', display: 'live' },
          },
        ],
      },
    ],
  });
  await goTo(page, 'C5');
  await page.keyboard.type('live\n');
  await expect(cards(page).first()).toContainText('Edited Sheet1 C5');
  await expect(cards(page).first().locator('[data-value="new"]')).toHaveText('live');
  await expect(cards(page).first()).toContainText(email);

  // ✕ closes it.
  await pane.getByRole('button', { name: 'Close' }).click();
  await expect(pane).toBeHidden();
});

test('Show Changes says only that changes are shown for files on the account', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
  await showChanges(page);
  await expect(changesPane(page).locator('.x-pane-body')).toHaveText(
    'Changes are shown for files saved to your account.',
  );
});

test('Show Changes says in one line when signed out or offline', async ({ page }) => {
  const email = `changes-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const history = fakeHistory(email);
  await page.route('**/api/files/*/history*', history.serve);
  await serverFile(page, email);
  // Signed out, as the server says.
  history.state.status = 401;
  await showChanges(page);
  await expect(changesPane(page).locator('.x-pane-body')).toHaveText(
    'This workbookSign in to see the changes to this file.',
  );
  await expect(cards(page)).toHaveCount(0);

  // Offline; back online, it shows them.
  history.state.status = 200;
  await page.context().setOffline(true);
  await changesPane(page).getByRole('button', { name: 'Close' }).click();
  await showChanges(page);
  await expect(changesPane(page)).toContainText(
    "You're offline. Changes show when you're back online.",
  );
  await page.context().setOffline(false);
  await expect(cards(page)).toHaveCount(50);
});

function versionsPane(page: Page) {
  return page.getByRole('complementary', { name: 'Version History' });
}

async function openVersionHistory(page: Page) {
  await run(page, 'Version History');
  await expect(versionsPane(page)).toBeVisible();
}

test("Version History lists the server's versions; restoring one is a change for everyone", async ({
  page,
  browser,
}) => {
  const email = `versions-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const history = fakeHistory(email);
  await page.route('**/api/files/*/history*', history.serve);
  await serverFile(page, email);
  await goTo(page, 'A1');
  await page.keyboard.type('Changed\n');
  await saved(page);

  // Another of the owner's browsers has it open too.
  const other = await newPage(browser);
  await other.page.route('**/api/files/*/history*', history.serve);
  await other.page.goto('/');
  await signIn(other.page, email);
  await other.page
    .getByRole('list', { name: 'On your account' })
    .getByRole('button', { name: 'Untitled spreadsheet' })
    .click();
  await expect(cell(other.page, 'A1')).toHaveText('Changed');

  await openVersionHistory(page);
  const pane = versionsPane(page);
  // No ⋯: the server keeps its versions itself.
  await expect(pane.getByRole('button', { name: 'More options' })).toHaveCount(0);
  const current = pane.getByRole('button', { name: 'Current version' });
  await expect(current).toContainText('Current Version');
  await expect(current).toHaveAttribute('aria-current', 'true');
  // Its editors, from the history.
  await expect(current.getByLabel('Edited by')).toContainText(email);
  await expect(current.getByLabel('Edited by')).toContainText('Robin');
  await expect(current.getByLabel('Edited by')).toContainText(`Claude (for ${email})`);
  // The version kept when it was backed up.
  const first = pane.getByRole('button', { name: /^Version of / });
  await expect(first).toHaveCount(1);

  // Shown read-only, then restored: one change, for every device, undone by undo.
  await first.click();
  const bar = page.getByRole('region', { name: 'Previous version' });
  await expect(bar).toContainText("You're viewing a previous version.");
  await expect(cell(page, 'A1')).toHaveText('Start');
  await bar.getByRole('button', { name: 'Restore' }).click();
  await expect(bar).toBeHidden();
  await expect(cell(page, 'A1')).toHaveText('Start');
  await expect(cell(other.page, 'A1')).toHaveText('Start');
  await saved(page);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(cell(page, 'A1')).toHaveText('Changed');
  await expect(cell(other.page, 'A1')).toHaveText('Changed');
  await other.context.close();
});

test('someone who may only view a file looks at its versions, and cannot restore one', async ({
  page,
  browser,
}) => {
  const email = `owner-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const viewerEmail = `viewer-${crypto.randomUUID().slice(0, 8)}@example.com`;
  await serverFile(page, email);
  await page.getByRole('button', { name: 'Share' }).click();
  const share = page.getByRole('dialog', { name: 'Share "Untitled spreadsheet"' });
  await share.getByRole('textbox', { name: 'Add people by email' }).fill(viewerEmail);
  await share.getByRole('combobox', { name: 'Permission', exact: true }).selectOption('view');
  await share.getByRole('button', { name: 'Send' }).click();
  await expect(share.getByRole('list', { name: 'People with access' })).toContainText(viewerEmail);
  await page.keyboard.press('Escape');

  const viewer = await newPage(browser);
  await viewer.page.goto('/');
  await signIn(viewer.page, viewerEmail);
  await viewer.page
    .getByRole('list', { name: 'On your account' })
    .getByRole('button', { name: 'Untitled spreadsheet' })
    .click();
  await expect(cell(viewer.page, 'A1')).toHaveText('Start');
  await openVersionHistory(viewer.page);
  await versionsPane(viewer.page)
    .getByRole('button', { name: /^Version of / })
    .click();
  const bar = viewer.page.getByRole('region', { name: 'Previous version' });
  await expect(bar).toContainText("You're viewing a previous version.");
  await expect(bar.getByRole('button', { name: 'Download' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Restore' })).toHaveCount(0);
  await viewer.context.close();
});
