// Renders the workbook editor at 1512 × 806, as spec/reference/excel/01-home-full-1512x806.jpg
// was taken (a new workbook, G10:G12 selected, Home shown), and puts it beside the reference:
//
//   pnpm build && node scripts/compare-excel.ts [out-dir]
//
// It writes, in out-dir (test-results/excel-compare by default): ours.png, the editor;
// side-by-side.png, Excel above and ours below; diff.png, where they differ, in red. Not run by
// CI: it is for a person (or an agent) to look at. It serves the built app with `vite preview`
// on PREVIEW_PORT (4990 by default).

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '..');
const out = resolve(process.argv[2] ?? join(root, 'test-results', 'excel-compare'));
const port = Number(process.env['PREVIEW_PORT'] ?? 4990);
const reference = join(root, 'spec', 'reference', 'excel', '01-home-full-1512x806.jpg');
const size = { width: 1512, height: 806 };

const server = spawn(
  'pnpm',
  ['--filter', '@usual-office/web', 'preview', '--port', String(port), '--strictPort', '--bypass-lock'],
  // In a group of its own, so that stopping it stops vite too.
  { cwd: root, stdio: 'ignore', detached: true },
);

async function waitForServer(url: string) {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`The preview did not start at ${url}`);
}

try {
  const url = `http://localhost:${port}`;
  await waitForServer(url);
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
  await page.goto(url);
  await page.getByRole('button', { name: 'New spreadsheet' }).click();
  const name = page.getByRole('textbox', { name: 'Name box' });
  await name.fill('G10:G12');
  await name.press('Enter');
  await page.getByRole('textbox', { name: 'File name' }).evaluate((input: HTMLInputElement) => {
    input.value = 'Book';
  });
  await page.mouse.move(756, 412);
  await page.evaluate(() => document.fonts.ready);
  const ours = await page.screenshot();
  writeFileSync(join(out, 'ours.png'), ours);

  // The corners at twice the size, as 02-top-left-zoom2x.png and the others were taken.
  const zoomed = await browser.newPage({ viewport: size, deviceScaleFactor: 2 });
  await zoomed.goto(url);
  await zoomed.getByRole('button', { name: 'New spreadsheet' }).click();
  await zoomed.getByRole('textbox', { name: 'Name box' }).fill('G10:G12');
  await zoomed.getByRole('textbox', { name: 'Name box' }).press('Enter');
  await zoomed.evaluate(() => document.fonts.ready);
  const corners: [string, { x: number; y: number; width: number; height: number }][] = [
    ['02-top-left-zoom2x.png', { x: 0, y: 0, width: 760, height: 200 }],
    ['03-top-right-zoom2x.png', { x: 752, y: 80, width: 760, height: 120 }],
    ['04-bottom-left-zoom2x.png', { x: 0, y: 740, width: 760, height: 66 }],
    ['05-bottom-right-zoom2x.png', { x: 1100, y: 740, width: 412, height: 66 }],
  ];
  for (const [file, clip] of corners) await zoomed.screenshot({ path: join(out, file), clip });

  // Side by side and the difference, drawn in a canvas.
  const toData = (bytes: Buffer, type: string) => `data:${type};base64,${bytes.toString('base64')}`;
  const composite = await page.evaluate(
    async ({ excel, mine, width, height }) => {
      const load = (src: string) =>
        new Promise<HTMLImageElement>((done) => {
          const img = new Image();
          img.onload = () => done(img);
          img.src = src;
        });
      const [a, b] = await Promise.all([load(excel), load(mine)]);
      const both = document.createElement('canvas');
      both.width = width;
      both.height = height * 2;
      const bc = both.getContext('2d')!;
      bc.drawImage(a, 0, 0, width, height);
      bc.drawImage(b, 0, height, width, height);
      const diff = document.createElement('canvas');
      diff.width = width;
      diff.height = height;
      const dc = diff.getContext('2d')!;
      dc.drawImage(a, 0, 0, width, height);
      const pa = dc.getImageData(0, 0, width, height);
      dc.drawImage(b, 0, 0, width, height);
      const pb = dc.getImageData(0, 0, width, height);
      const pd = dc.createImageData(width, height);
      for (let i = 0; i < pa.data.length; i += 4) {
        const d =
          Math.abs(pa.data[i]! - pb.data[i]!) +
          Math.abs(pa.data[i + 1]! - pb.data[i + 1]!) +
          Math.abs(pa.data[i + 2]! - pb.data[i + 2]!);
        const grey = (pa.data[i]! + pa.data[i + 1]! + pa.data[i + 2]!) / 3;
        const faint = 200 + grey / 5;
        pd.data[i] = d > 48 ? 230 : faint;
        pd.data[i + 1] = d > 48 ? 30 : faint;
        pd.data[i + 2] = d > 48 ? 30 : faint;
        pd.data[i + 3] = 255;
      }
      dc.putImageData(pd, 0, 0);
      return { both: both.toDataURL('image/png'), diff: diff.toDataURL('image/png') };
    },
    {
      excel: toData(readFileSync(reference), 'image/jpeg'),
      mine: toData(ours, 'image/png'),
      width: size.width,
      height: size.height,
    },
  );
  const save = (file: string, dataUrl: string) =>
    writeFileSync(join(out, file), Buffer.from(dataUrl.split(',')[1] ?? '', 'base64'));
  save('side-by-side.png', composite.both);
  save('diff.png', composite.diff);
  await browser.close();
  console.log(`Wrote ours.png, side-by-side.png and diff.png in ${out}`);
} finally {
  if (server.pid !== undefined) process.kill(-server.pid);
}
