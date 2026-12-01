// The browser render_page takes its pictures in: Cloudflare's Browser Rendering, bound as
// `BROWSER` (docs/server.md), through its Puppeteer. Without the binding there is none, and
// render_page says so. With the test hook `RENDERING=stand-in` (tests only, never in a deploy's
// config), a stand-in that opens nothing and gives the address it was asked to open, for tests to
// open the render view themselves.

import { launch as launchBrowser } from '@cloudflare/puppeteer';

import type { Env } from '../env.ts';
import { capture, type CaptureBrowser, type Captured, VIEWPORT_HEIGHT } from './capture.ts';

/** A picture of the page at `address`, `width` wide. */
export type Renderer = (address: string, width: number) => Promise<Captured & { address?: string }>;

/** Browser Rendering's browser, as `capture` uses it. */
async function launch(binding: Fetcher): Promise<CaptureBrowser> {
  const browser = await launchBrowser(binding);
  return {
    async newPage() {
      const page = await browser.newPage();
      return {
        setViewport: (viewport) => page.setViewport(viewport),
        async goto(address, timeoutMs) {
          await page.goto(address, { waitUntil: 'load', timeout: timeoutMs });
        },
        async waitFor(expression, timeoutMs) {
          await page.waitForFunction(expression, { timeout: timeoutMs, polling: 100 });
        },
        evaluate: (expression) => page.evaluate(expression),
        screenshot: () => page.screenshot({ type: 'png', encoding: 'base64' }),
      };
    },
    close: () => browser.close(),
  };
}

/** A PNG of one white pixel. */
const WHITE_PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

const standIn: Renderer = (address, width) =>
  Promise.resolve({
    png: WHITE_PIXEL,
    width,
    height: VIEWPORT_HEIGHT,
    errors: [],
    timedOut: false,
    address,
  });

export function rendererFor(env: Env): Renderer | undefined {
  if (env.RENDERING === 'stand-in') return standIn;
  const binding = env.BROWSER;
  if (binding === undefined) return undefined;
  return (address, width) => capture(() => launch(binding), address, width);
}
