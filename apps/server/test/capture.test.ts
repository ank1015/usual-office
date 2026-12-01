// Taking render_page's picture (src/render/capture.ts), with a stand-in for Puppeteer: what it
// asks of the browser, in order, and what it makes of what the render view says.

import type { RenderSignal } from '@usual-office/core/render';
import { expect, test } from 'vitest';

import {
  APP_LOAD_MS,
  capture,
  type CaptureBrowser,
  MAX_HEIGHT,
  VIEWPORT_HEIGHT,
} from '../src/render/capture.ts';

class Timeout extends Error {
  override name = 'TimeoutError';
}

/** A browser whose view says `signals` in turn (the last one again after), or never. */
function browser(signals: (RenderSignal | undefined)[], fail?: Error) {
  const calls: string[] = [];
  let read = 0;
  const made: CaptureBrowser = {
    newPage: () =>
      Promise.resolve({
        setViewport({ width, height }) {
          calls.push(`viewport ${width}x${height}`);
          return Promise.resolve();
        },
        goto(address, timeoutMs) {
          calls.push(`goto ${address} ${timeoutMs}`);
          return Promise.resolve();
        },
        waitFor(expression, timeoutMs) {
          calls.push(`wait ${expression} ${timeoutMs}`);
          if (fail !== undefined) return Promise.reject(fail);
          return signals[0] === undefined
            ? Promise.reject(new Timeout('Waiting failed: 30000ms exceeded'))
            : Promise.resolve();
        },
        evaluate(expression) {
          calls.push(`evaluate ${expression.slice(0, 24)}`);
          if (!expression.startsWith('window.')) return Promise.resolve(undefined);
          const signal = signals[Math.min(read, signals.length - 1)];
          read += 1;
          return Promise.resolve(signal);
        },
        screenshot() {
          calls.push('screenshot');
          return Promise.resolve('cGljdHVyZQ==');
        },
      }),
    close() {
      calls.push('close');
      return Promise.resolve();
    },
  };
  return { calls, launch: () => Promise.resolve(made) };
}

test('opens the view at the width asked, waits for it, makes the window as tall as the page, and closes', async () => {
  const settled = { height: 2400, errors: [], timedOut: false };
  const later = {
    ...settled,
    errors: [{ source: 'script' as const, message: 'Late' }],
  };
  const { calls, launch } = browser([settled, later]);
  const shot = await capture(launch, 'https://office.test/#/render/k', 390);
  expect(shot).toEqual({
    png: 'cGljdHVyZQ==',
    width: 390,
    height: 2400,
    errors: [{ source: 'script', message: 'Late' }],
    timedOut: false,
  });
  expect(calls).toEqual([
    `viewport 390x${VIEWPORT_HEIGHT}`,
    `goto https://office.test/#/render/k ${APP_LOAD_MS}`,
    expect.stringMatching(/^wait window.usualRender !== undefined \d+$/),
    'evaluate window.usualRender',
    'viewport 390x2400',
    'evaluate new Promise((done) => re',
    'screenshot',
    'evaluate window.usualRender',
    'close',
  ]);
});

test('a page shorter than the window is the window; one taller than 4000 pixels is cut there', async () => {
  const short = browser([{ height: 300, errors: [], timedOut: false }]);
  expect((await capture(short.launch, 'a', 1280)).height).toBe(VIEWPORT_HEIGHT);
  expect(short.calls.filter((call) => call.startsWith('viewport'))).toEqual([
    `viewport 1280x${VIEWPORT_HEIGHT}`,
  ]);
  const tall = browser([{ height: 12_000, errors: [], timedOut: true }]);
  const shot = await capture(tall.launch, 'a', 1280);
  expect(shot.height).toBe(MAX_HEIGHT);
  expect(shot.timedOut).toBe(true);
});

test('a view that never says is pictured as it is, saying it stopped waiting', async () => {
  const { calls, launch } = browser([undefined]);
  const shot = await capture(launch, 'a', 800);
  expect(shot.timedOut).toBe(true);
  expect(shot.height).toBe(VIEWPORT_HEIGHT);
  expect(shot.errors).toEqual([
    { source: 'render', message: expect.stringContaining('did not show the page in time') },
  ]);
  expect(calls).toContain('screenshot');
  expect(calls.at(-1)).toBe('close');
});

test('a view that could not show the page says why', async () => {
  const failed = { height: 800, errors: [], timedOut: false, failed: 'Its minute is over.' };
  const shot = await capture(browser([failed]).launch, 'a', 800);
  expect(shot.failed).toBe('Its minute is over.');
});

test('the browser is closed when something else goes wrong, which is not hidden', async () => {
  const { calls, launch } = browser([undefined], new Error('Target closed'));
  await expect(capture(launch, 'a', 800)).rejects.toThrow('Target closed');
  expect(calls.at(-1)).toBe('close');
});
