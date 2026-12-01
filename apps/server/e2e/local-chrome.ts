// `wrangler dev` runs the `browser` binding (render_page, decision 0024) with a Chrome of its own,
// which it downloads the first time. The tests use the Chromium Playwright has instead, linked
// where wrangler looks for its Chrome in the cache given (the tests' XDG_CACHE_HOME), so that no
// browser is downloaded. Run by serve.sh: `node e2e/local-chrome.ts <cache>`.

import { mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, sep } from 'node:path';

const [cache] = process.argv.slice(2);
if (cache === undefined) throw new Error('Give the cache folder: node e2e/local-chrome.ts <cache>');

// The Chrome wrangler asks for: miniflare's, which changes as wrangler is upgraded.
const require = createRequire(import.meta.url);
const miniflare = createRequire(require.resolve('wrangler/package.json')).resolve('miniflare');
const version = /var BROWSER_VERSION = "([\d.]+)"/.exec(readFileSync(miniflare, 'utf8'))?.[1];
if (version === undefined) throw new Error("wrangler's Chrome version is not in miniflare's code");

// Playwright's Chromium is a Chrome for Testing folder (chrome-mac-arm64, chrome-linux64, …), as
// wrangler's own is.
const { chromium } = await import('@playwright/test');
const parts = chromium.executablePath().split(sep);
const at = parts.findIndex((part) => /^chrome-(mac|linux|win)/.test(part));
const folder = parts[at];
const platforms: Record<string, string> = {
  'chrome-mac-arm64': 'mac_arm',
  'chrome-mac-x64': 'mac',
  'chrome-linux64': 'linux',
  'chrome-win64': 'win64',
};
const platform = folder === undefined ? undefined : platforms[folder];
if (folder === undefined || platform === undefined) {
  throw new Error(
    `Playwright's Chromium is not a Chrome for Testing: ${chromium.executablePath()}`,
  );
}

const dir = join(cache, '.wrangler', 'chrome', `${platform}-${version}`);
mkdirSync(dir, { recursive: true });
rmSync(join(dir, folder), { force: true });
symlinkSync(parts.slice(0, at + 1).join(sep), join(dir, folder));
