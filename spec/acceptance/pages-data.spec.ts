// The acceptance tests of spec/pages/data.md that run in the app alone: a page changing cells,
// and the Data tab. "To those who may only view" needs a file shared to view: it is in
// apps/server/e2e/page-data.spec.ts.

import { expect, type Page, test } from '@playwright/test';

async function newSpreadsheet(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  await expect(page.getByRole('grid', { name: 'Sheet' })).toBeVisible();
}

const tabs = (page: Page) => page.getByRole('tablist', { name: 'Sheets' });
const tab = (page: Page, name: string) => tabs(page).getByRole('tab', { name, exact: true });
const cell = (page: Page, address: string) =>
  page.getByRole('gridcell', { name: address, exact: true });
const ribbon = (page: Page) => page.getByRole('tablist', { name: 'Workbook commands' });
const panel = (page: Page) => page.getByRole('tabpanel');
const shown = (page: Page) => page.frameLocator('iframe[title="Page1"]');
const pane = (page: Page) => page.getByRole('complementary', { name: 'Data' });

/** A new page after Sheet1, with `html` applied from its code, then the code closed. */
async function pageWith(page: Page, html: string) {
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page
    .getByRole('menu', { name: 'Add' })
    .getByRole('menuitem', { name: 'HTML artifact' })
    .click();
  await expect(tab(page, 'Page1')).toHaveAttribute('aria-selected', 'true');
  await page
    .getByRole('region', { name: 'Page Page1' })
    .getByRole('button', { name: 'Edit HTML' })
    .click();
  const code = page.getByRole('complementary', { name: 'Code' });
  await code.getByRole('textbox', { name: 'Page HTML' }).fill(html);
  await code.getByRole('button', { name: 'Apply' }).click();
  await code.getByRole('button', { name: 'Close code' }).click();
  await expect(code).toHaveCount(0);
}

/** Data › Add Binding, by name and range. */
async function addBinding(page: Page, name: string, range: string) {
  await ribbon(page).getByRole('tab', { name: 'Data' }).click();
  await panel(page).getByRole('button', { name: 'Add Binding' }).click();
  const box = pane(page).getByRole('textbox', { name: 'Binding name' });
  await expect(box).toBeFocused();
  await box.fill(name);
  await pane(page).getByRole('textbox', { name: 'Binding range' }).fill(range);
  await pane(page).getByRole('button', { name: 'Add', exact: true }).click();
}

async function undo(page: Page) {
  await ribbon(page).getByRole('tab', { name: 'Home' }).click();
  await panel(page).getByRole('button', { name: 'Undo', exact: true }).click();
}

async function redo(page: Page) {
  await ribbon(page).getByRole('tab', { name: 'Home' }).click();
  await panel(page).getByRole('button', { name: 'Redo', exact: true }).click();
}

/** A button per call, each saying in #said how it went; the cells it changes, shown. */
const WRITES = `<button>One</button><button>Many</button><button>Clear</button>
<button>Bare</button><button>Onto page</button>
<p>A1 <b id="a1" data-bind="Sheet1!A1"></b> A2 <b id="a2" data-bind="Sheet1!A2"></b>
B2 <b id="b2" data-bind="Sheet1!B2"></b></p>
<p id="said"></p>
<script>
const say = (text) => { document.getElementById('said').textContent = text; };
const calls = {
  One: () => usual.setCell('Sheet1!B2', '42'),
  Many: () => usual.setCells([{ address: 'Sheet1!A1', input: 'x' }, { address: 'Sheet1!A2', input: '=B2*2' }]),
  Clear: () => usual.clearRange('Sheet1!A1:B2'),
  Bare: () => usual.setCell('B2', '1'),
  'Onto page': () => usual.setCell('Page1!A1', '1'),
};
for (const button of document.querySelectorAll('button')) {
  button.addEventListener('click', () => calls[button.textContent]().then(
    () => say(button.textContent + ': made'),
    (error) => say(button.textContent + ': ' + error.message),
  ));
}
</script>`;

test('[PAGES-DATA-001] a page changes cells: setCell, setCells, clearRange', async ({ page }) => {
  await newSpreadsheet(page);
  await pageWith(page, WRITES);
  const frame = shown(page);
  const said = frame.locator('#said');

  await frame.getByRole('button', { name: 'One' }).click();
  await expect(said).toHaveText('One: made');
  await expect(frame.locator('#b2')).toHaveText('42');

  await frame.getByRole('button', { name: 'Many' }).click();
  await expect(said).toHaveText('Many: made');
  await expect(frame.locator('#a1')).toHaveText('x');
  await expect(frame.locator('#a2')).toHaveText('84');

  // An address must name a sheet: one naming nothing, or a page, is refused, saying why.
  await frame.getByRole('button', { name: 'Bare' }).click();
  await expect(said).toHaveText('Bare: Name the sheet, as in Sheet1!B2: a page has no cells');
  await frame.getByRole('button', { name: 'Onto page' }).click();
  await expect(said).toHaveText('Onto page: Page1 is a page, which has no cells: name a sheet');
  await expect(frame.locator('#b2')).toHaveText('42');

  // As if typed there: the sheet has them.
  await tab(page, 'Sheet1').click();
  await expect(cell(page, 'A1')).toHaveText('x');
  await expect(cell(page, 'A2')).toHaveText('84');
  await expect(cell(page, 'B2')).toHaveText('42');

  await tab(page, 'Page1').click();
  await frame.getByRole('button', { name: 'Clear' }).click();
  await expect(said).toHaveText('Clear: made');
  await expect(frame.locator('#b2')).toHaveText('');
  await tab(page, 'Sheet1').click();
  await expect(cell(page, 'A1')).toHaveText('');
  await expect(cell(page, 'B2')).toHaveText('');
});

test('[PAGES-DATA-002] only when a person acts: not as it opens, later, in Edit mode, or past 20 a second', async ({
  page,
}) => {
  await newSpreadsheet(page);
  await pageWith(
    page,
    `<p id="opened"></p><p id="later"></p><p id="flood"></p><p id="key">Press k</p>
<button>Later</button><button>Flood</button>
<script>
const say = (id, text) => { document.getElementById(id).textContent = text; };
usual.setCell('Sheet1!A1', 'opened').then(() => say('opened', 'made'), (e) => say('opened', e.message));
document.querySelector('button').addEventListener('click', () => setTimeout(() => {
  usual.setCell('Sheet1!A2', 'later').then(() => say('later', 'made'), (e) => say('later', e.message));
}, 6000));
document.querySelectorAll('button')[1].addEventListener('click', async () => {
  const all = await Promise.allSettled(Array.from({ length: 25 }, (_, i) => usual.setCell('Sheet1!C1', String(i))));
  const refused = all.filter((r) => r.status === 'rejected');
  say('flood', (all.length - refused.length) + ' made, ' + refused.length + ' refused: ' + refused[0].reason.message);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'k') usual.setCell('Sheet1!A3', 'key').then(() => say('key', 'made'), (e) => say('key', e.message));
});
</script>`,
  );
  const frame = shown(page);
  const NOT_ACTING = 'A page changes cells only when someone clicks or types in it';
  // As it opens: refused, and nothing changes.
  await expect(frame.locator('#opened')).toHaveText(NOT_ACTING);

  // Past 20 a second.
  await frame.getByRole('button', { name: 'Flood' }).click();
  await expect(frame.locator('#flood')).toHaveText(
    '20 made, 5 refused: A page changes cells at most 20 times a second',
  );

  // Later than a few seconds after the click (5 seconds, as a browser's user activation lasts).
  await frame.getByRole('button', { name: 'Later' }).click();
  await expect(frame.locator('#later')).toHaveText(NOT_ACTING, { timeout: 10_000 });

  // In Edit mode, a key pressed in the page.
  await ribbon(page).getByRole('tab', { name: 'Home' }).click();
  await panel(page).getByRole('button', { name: 'Edit Page', exact: true }).click();
  await frame.locator('#key').click();
  await page.keyboard.press('k');
  await expect(frame.locator('#key')).toHaveText('A page changes no cells in Edit mode');
  // Out of it, the same key changes the cell.
  await panel(page).getByRole('button', { name: 'Edit Page', exact: true }).click();
  await frame.locator('#key').click();
  await page.keyboard.press('k');
  await expect(frame.locator('#key')).toHaveText('made');

  await tab(page, 'Sheet1').click();
  await expect(cell(page, 'A1')).toHaveText('');
  await expect(cell(page, 'A2')).toHaveText('');
  await expect(cell(page, 'A3')).toHaveText('key');
  await expect(cell(page, 'C1')).toHaveText('19');
});

test('[PAGES-DATA-003] an input, select or textarea bound to one cell shows its input and changes it', async ({
  page,
  context,
}) => {
  await newSpreadsheet(page);
  await page.keyboard.type('Ann');
  await page.keyboard.press('Tab');
  await page.keyboard.type('FALSE');
  await page.keyboard.press('Tab');
  await page.keyboard.type('S');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.type('=2+3\n');
  await pageWith(
    page,
    `<input aria-label="Name" data-bind="Sheet1!A1">
<input type="checkbox" aria-label="Paid" data-bind="paid">
<select aria-label="Size" data-bind="Sheet1!C1"><option>S</option><option>M</option><option>L</option></select>
<textarea aria-label="Note" data-bind="Sheet1!D1"></textarea>
<input aria-label="Sum" data-bind="Sheet1!E1">
<input aria-label="Both" data-bind="Sheet1!A1:B1">
<p>A1 <b id="a1" data-bind="Sheet1!A1"></b> B1 <b id="b1" data-bind="Sheet1!B1"></b>
C1 <b id="c1" data-bind="Sheet1!C1"></b> D1 <b id="d1" data-bind="Sheet1!D1"></b></p>`,
  );
  await addBinding(page, 'paid', 'Sheet1!B1');
  const frame = shown(page);
  const name = frame.getByRole('textbox', { name: 'Name' });
  // The cell's input, not what it shows.
  await expect(frame.getByRole('textbox', { name: 'Sum' })).toHaveValue('=2+3');
  await expect(name).toHaveValue('Ann');
  await expect(frame.getByRole('checkbox', { name: 'Paid' })).not.toBeChecked();
  await expect(frame.getByRole('combobox', { name: 'Size' })).toHaveValue('S');
  // Of more than one cell, the first.
  await expect(frame.getByRole('textbox', { name: 'Both' })).toHaveValue('Ann');

  await name.fill('Bea');
  await name.press('Enter');
  await expect(frame.locator('#a1')).toHaveText('Bea');
  await frame.getByRole('checkbox', { name: 'Paid' }).check();
  await expect(frame.locator('#b1')).toHaveText('TRUE');
  const size = frame.getByRole('combobox', { name: 'Size' });
  // Chosen as a person does: a click on it, then the option.
  await size.click();
  await size.selectOption('M');
  await expect(frame.locator('#c1')).toHaveText('M');
  const note = frame.getByRole('textbox', { name: 'Note' });
  await note.fill('Paid by card');
  await frame.locator('#a1').click();
  await expect(frame.locator('#d1')).toHaveText('Paid by card');

  // Bound to more than one cell, it changes nothing.
  const both = frame.getByRole('textbox', { name: 'Both' });
  await expect(both).toHaveValue('Bea');
  await both.fill('Cy');
  await both.press('Enter');
  await frame.locator('#a1').click();
  await expect(both).toHaveValue('Bea');
  await expect(frame.locator('#a1')).toHaveText('Bea');

  // Kept up to date, but not while it has the keyboard: someone else changes A1 meanwhile.
  await name.click();
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByRole('textbox', { name: 'Name box' }).fill('A1');
  await other.keyboard.press('Enter');
  await other.keyboard.type('Dee\n');
  await expect(frame.locator('#a1')).toHaveText('Dee');
  await expect(name).toHaveValue('Bea');
  await frame.locator('#c1').click();
  await expect(name).toHaveValue('Dee');
  await expect(both).toHaveValue('Dee');
});

test('[PAGES-DATA-004] each change is one change, the person’s, undone and seen at once', async ({
  page,
  context,
}) => {
  await newSpreadsheet(page);
  await page.keyboard.type('before\n');
  await pageWith(
    page,
    `<button>Write</button><p id="a1" data-bind="Sheet1!A1"></p><p id="b1" data-bind="Sheet1!B1"></p>
<script>
document.querySelector('button').addEventListener('click', () =>
  usual.setCells([{ address: 'Sheet1!A1', input: 'after' }, { address: 'Sheet1!B1', input: '2' }]));
</script>`,
  );
  const frame = shown(page);
  await expect(frame.locator('#a1')).toHaveText('before');
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(cell(other, 'A1')).toHaveText('before');

  await frame.getByRole('button', { name: 'Write' }).click();
  await expect(frame.locator('#a1')).toHaveText('after');
  await expect(frame.locator('#b1')).toHaveText('2');
  // Shown to others at once.
  await expect(cell(other, 'A1')).toHaveText('after');
  await expect(cell(other, 'B1')).toHaveText('2');

  // Undone as one, and redone.
  await undo(page);
  await expect(frame.locator('#a1')).toHaveText('before');
  await expect(frame.locator('#b1')).toHaveText('');
  await expect(cell(other, 'A1')).toHaveText('before');
  await redo(page);
  await expect(frame.locator('#a1')).toHaveText('after');
  await expect(frame.locator('#b1')).toHaveText('2');
  // One more undo is the page's HTML, not half the change.
  await undo(page);
  await undo(page);
  await expect(page.getByText('This page is empty.')).toBeVisible();
});

test('[PAGES-DATA-005] the Data pane lists bindings; they are added, changed, renamed and taken out', async ({
  page,
}) => {
  await newSpreadsheet(page);
  await page.keyboard.type('a');
  await page.keyboard.press('Tab');
  await page.keyboard.type('1\nb');
  await page.keyboard.press('Tab');
  await page.keyboard.type('2\n');
  // A sheet whose name is quoted in a range.
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menu', { name: 'Add' }).getByRole('menuitem', { name: 'Sheet' }).click();
  await tab(page, 'Sheet2').dblclick();
  const rename = tabs(page).getByRole('textbox', { name: 'Sheet name' });
  await rename.fill('My data');
  await rename.press('Enter');
  await expect(tab(page, 'My data')).toBeVisible();
  await page.keyboard.type('kept\n');
  await tab(page, 'Sheet1').click();
  await pageWith(
    page,
    '<p id="one" data-bind="sales"></p><span data-bind="sales"></span><b id="mine" data-bind="mine"></b>',
  );
  await expect(ribbon(page).getByRole('tab')).toHaveText([
    'Home',
    'Insert',
    'Design',
    'Data',
    'Code',
    'View',
    'Review',
  ]);
  await ribbon(page).getByRole('tab', { name: 'Data' }).click();
  const dataPane = panel(page).getByRole('button', { name: 'Data Pane' });
  await dataPane.click();
  await expect(dataPane).toHaveAttribute('aria-pressed', 'true');
  await expect(pane(page)).toBeVisible();
  await dataPane.click();
  await expect(pane(page)).toHaveCount(0);

  const frame = shown(page);
  await addBinding(page, 'sales', 'Sheet1!A1:B2');
  const bindings = pane(page).getByRole('list', { name: 'Bindings' });
  await expect(bindings.getByRole('textbox', { name: 'Name of sales' })).toHaveValue('sales');
  await expect(bindings.getByRole('textbox', { name: 'Range of sales' })).toHaveValue(
    'Sheet1!A1:B2',
  );
  await expect(bindings.getByLabel('Shown by 2 elements')).toHaveText('2');
  await expect(frame.locator('#one')).toHaveText('a, 1, b, 2');
  await addBinding(page, 'mine', "'My data'!A1");
  await expect(bindings.getByRole('textbox', { name: 'Range of mine' })).toHaveValue(
    "'My data'!A1",
  );
  await expect(frame.locator('#mine')).toHaveText('kept');

  // Its range changed by editing it, as one change.
  const range = bindings.getByRole('textbox', { name: 'Range of sales' });
  await range.fill('Sheet1!A1:A2');
  await range.press('Enter');
  await expect(frame.locator('#one')).toHaveText('a, b');
  await undo(page);
  await expect(frame.locator('#one')).toHaveText('a, 1, b, 2');
  await expect(range).toHaveValue('Sheet1!A1:B2');

  // Renamed: the elements that showed it show it by its new name; one change.
  const name = bindings.getByRole('textbox', { name: 'Name of sales' });
  await name.fill('revenue');
  await name.press('Enter');
  await expect(bindings.getByRole('textbox', { name: 'Name of revenue' })).toHaveValue('revenue');
  await expect(bindings.getByLabel('Shown by 2 elements')).toHaveText('2');
  await expect(frame.locator('[data-bind="revenue"]')).toHaveCount(2);
  await expect(frame.locator('#one')).toHaveText('a, 1, b, 2');
  await undo(page);
  await expect(bindings.getByRole('textbox', { name: 'Name of sales' })).toHaveValue('sales');
  await expect(frame.locator('[data-bind="sales"]')).toHaveCount(2);

  // A name or range the page cannot have is refused, saying why, in the pane.
  await addBinding(page, '1st', 'Sheet1!A1');
  await expect(pane(page).getByRole('alert')).toHaveText(
    "a binding's name is 1 to 64 letters, digits and _, not starting with a digit",
  );
  await expect(page.getByRole('alert')).toHaveCount(1);
  await pane(page).getByRole('textbox', { name: 'Binding name' }).fill('first');
  await pane(page).getByRole('textbox', { name: 'Binding range' }).fill('A1');
  await pane(page).getByRole('button', { name: 'Add', exact: true }).click();
  await expect(pane(page).getByRole('alert')).toHaveText(
    'Name the sheet, as in Sheet1!A1: a page has no cells',
  );
  await expect(bindings.getByRole('listitem')).toHaveCount(2);

  // Taken out by its ✕.
  await bindings.getByRole('button', { name: 'Remove sales' }).click();
  await expect(bindings.getByRole('listitem')).toHaveCount(1);
  await expect(bindings.getByRole('textbox', { name: 'Name of sales' })).toHaveCount(0);
  await undo(page);
  await expect(bindings.getByRole('textbox', { name: 'Name of sales' })).toHaveValue('sales');
});

test('[PAGES-DATA-006] the Data pane lists bound elements, marks those that show nothing, selects one', async ({
  page,
}) => {
  await newSpreadsheet(page);
  await page.keyboard.type('Revenue');
  await page.keyboard.press('Tab');
  await page.keyboard.type('1200\n');
  await pageWith(
    page,
    `<p data-bind="total"></p><p data-bind="nothing"></p><p data-bind="Nowhere!A1"></p>
<input aria-label="Name" data-bind="Sheet1!A1">`,
  );
  await addBinding(page, 'total', 'Sheet1!B1');
  const list = pane(page).getByRole('list', { name: 'Bound elements' });
  await expect(list.getByRole('button')).toHaveCount(4);
  await expect(list.getByRole('button', { name: 'p: total' })).toContainText('1200');
  await expect(list.getByRole('button', { name: 'p: nothing' })).toContainText(
    'No binding has the name',
  );
  await expect(list.getByRole('button', { name: 'p: Nowhere!A1' })).toContainText(
    "The address names no sheet's cells",
  );
  await expect(list.getByRole('button', { name: 'input: Sheet1!A1' })).toContainText('Revenue');

  await list.getByRole('button', { name: 'p: total' }).click();
  await ribbon(page).getByRole('tab', { name: 'Home' }).click();
  await expect(panel(page).getByRole('button', { name: 'Edit Page', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Selected: it can be taken out.
  await panel(page).getByRole('button', { name: 'Delete Element', exact: true }).click();
  await expect(list.getByRole('button')).toHaveCount(3);
  await expect(list.getByRole('button', { name: 'p: total' })).toHaveCount(0);
});

test('[PAGES-DATA-007] the Data pane lists what the page read and changed, most recent first', async ({
  page,
}) => {
  await newSpreadsheet(page);
  await page.keyboard.type('1\n');
  await pageWith(
    page,
    `<button>Write</button><p id="done"></p>
<script>
(async () => {
  await usual.getRange('Sheet1!A1:B2');
  await usual.getCell('Sheet1!A1');
  await usual.getBinding('total');
  document.getElementById('done').textContent = 'read';
})();
document.querySelector('button').addEventListener('click', async () => {
  await usual.setCell('Sheet1!C1', '9');
  await usual.setCells([{ address: 'Sheet1!C2', input: '1' }, { address: 'Sheet1!C3', input: '2' }]);
  document.getElementById('done').textContent = 'written';
});
</script>`,
  );
  // The binding added starts the page again, which reads it then.
  await addBinding(page, 'total', 'Sheet1!A1');
  const frame = shown(page);
  await expect(frame.locator('#done')).toHaveText('read');
  const read = pane(page).getByRole('list', { name: 'Read' });
  await expect(read.getByRole('listitem')).toHaveText([
    'total: Sheet1!A1',
    'Sheet1!A1',
    'Sheet1!A1:B2',
  ]);
  await expect(pane(page).getByRole('region', { name: 'Changed' })).toContainText('None');

  await frame.getByRole('button', { name: 'Write' }).click();
  await expect(frame.locator('#done')).toHaveText('written');
  await expect(pane(page).getByRole('list', { name: 'Changed' }).getByRole('listitem')).toHaveText([
    'Sheet1!C2, Sheet1!C3',
    'Sheet1!C1',
  ]);

  // Since it started: started again, it has changed nothing yet.
  await ribbon(page).getByRole('tab', { name: 'Code' }).click();
  await panel(page).getByRole('button', { name: 'Reload Page' }).click();
  await expect(pane(page).getByRole('region', { name: 'Changed' })).toContainText('None');
  await expect(read.getByRole('listitem')).toHaveCount(3);
});
