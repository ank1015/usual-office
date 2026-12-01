// Taking the picture (decision 0024): a browser opens the app's render view of the page, at the
// width asked and the window's usual height, waits for the view to say the page settled (or that
// it stopped waiting), makes the window as tall as the page, takes a PNG, and closes. The browser
// is given, as what this needs of Puppeteer: Cloudflare's Browser Rendering (browser.ts), or a
// stand-in in tests.

import {
  MAX_RENDER_ERRORS,
  RENDER_SIGNAL,
  RENDER_WAIT_MS,
  type RenderError,
  type RenderSignal,
} from '@usual-office/core/render';

/** The window's height before it is made the page's: a laptop's. */
export const VIEWPORT_HEIGHT = 800;
/** The tallest picture. */
export const MAX_HEIGHT = 4000;
/** How long the app has to start, before the view starts waiting for the page. */
export const APP_LOAD_MS = 15_000;

/** What this needs of a Puppeteer page. */
export interface CapturePage {
  setViewport(viewport: { width: number; height: number }): Promise<void>;
  /** Opens the address, resolved once its document has loaded. */
  goto(address: string, timeoutMs: number): Promise<void>;
  /** Resolved once `expression` is true in the page; a `TimeoutError` after `timeoutMs`. */
  waitFor(expression: string, timeoutMs: number): Promise<void>;
  evaluate(expression: string): Promise<unknown>;
  /** A PNG of the window, in base64. */
  screenshot(): Promise<string>;
}

export interface CaptureBrowser {
  newPage(): Promise<CapturePage>;
  close(): Promise<void>;
}

export type Captured = {
  /** The PNG, in base64. */
  png: string;
  width: number;
  height: number;
  errors: RenderError[];
  timedOut: boolean;
  /** Why the view could not show the page at all. */
  failed?: string;
};

function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError';
}

function signalOf(value: unknown): RenderSignal | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const signal = value as Partial<RenderSignal>;
  if (typeof signal.height !== 'number' || !Array.isArray(signal.errors)) return undefined;
  return value as RenderSignal;
}

const SIGNAL = `window.${RENDER_SIGNAL}`;
/** Two frames: what the window's new size laid out is painted. */
const PAINTED = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))';

/** The page at `address`, `width` wide, as tall as it is (at most MAX_HEIGHT). */
export async function capture(
  launch: () => Promise<CaptureBrowser>,
  address: string,
  width: number,
): Promise<Captured> {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.setViewport({ width, height: VIEWPORT_HEIGHT });
    let signal: RenderSignal | undefined;
    let stopped: string | undefined;
    try {
      await page.goto(address, APP_LOAD_MS);
      await page.waitFor(`${SIGNAL} !== undefined`, APP_LOAD_MS + RENDER_WAIT_MS);
      signal = signalOf(await page.evaluate(SIGNAL));
    } catch (error) {
      // The app itself did not start, or never said: the picture is of what there is.
      if (!isTimeout(error)) throw error;
      stopped = `The app did not show the page in time (${error instanceof Error ? error.message : String(error)}).`;
    }
    const height = Math.min(Math.max(Math.ceil(signal?.height ?? 0), VIEWPORT_HEIGHT), MAX_HEIGHT);
    if (height !== VIEWPORT_HEIGHT) {
      await page.setViewport({ width, height });
      await page.evaluate(PAINTED);
    }
    const png = await page.screenshot();
    // What went wrong while the picture was taken too.
    const last = signalOf(await page.evaluate(SIGNAL)) ?? signal;
    const errors = [...(last?.errors ?? [])].slice(0, MAX_RENDER_ERRORS);
    if (stopped !== undefined) errors.push({ source: 'render', message: stopped });
    return {
      png,
      width,
      height,
      errors,
      timedOut: stopped !== undefined || (last?.timedOut ?? false),
      ...(last?.failed === undefined ? {} : { failed: last.failed }),
    };
  } finally {
    await browser.close();
  }
}
