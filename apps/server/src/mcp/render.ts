// render_page (decision 0024, spec/pages/data.md, PAGES-RENDER-001 and 002): a picture of a page
// as a person sees it, and what went wrong as it ran. Once the agent is found to be allowed to read
// the file (as opening it in a script), a key good for a minute for that page alone is made, and the server's
// browser opens the app's render view with it (src/render).

import type { SheetInfo } from '@usual-office/core';
import { z } from 'zod';

import { overLimit } from '../rateLimit.ts';
import type { Renderer } from '../render/browser.ts';
import { makeRenderKey } from '../render/keys.ts';
import type { FileEntry } from './access.ts';
import { type Actor, deviceOf } from './actor.ts';
import { Refusal } from './refusal.ts';

export const MIN_WIDTH = 320;
export const MAX_WIDTH = 1920;
export const DEFAULT_WIDTH = 1280;
/** Pictures an agent may take: each one is a browser's time. */
export const RENDER_LIMIT = { max: 10, windowMs: 60_000 };

const WIDTH = `width is in CSS pixels, from ${MIN_WIDTH} to ${MAX_WIDTH}`;

export const RENDER_PAGE = {
  title: 'See a page',
  description: `A picture (PNG) of an HTML page of the workbook as a person sees it, with its data, and what went wrong as it ran: its scripts' errors and unhandled rejections, usual.reportError calls, requests its policy refused (a site the workbook does not allow: wb.allowSite), and what failed to load. Use it after a script you ran with the run tool changes a page (page.setHtml, page.editHtml), to see what you made and fix what is wrong. The page is shown at the width asked (${DEFAULT_WIDTH} if not given; 390 is a phone's, 768 a tablet's), as tall as it is (at most 4000 pixels), once it has loaded and settled (at most 15 seconds: timedOut says it had to stop waiting). Nothing is changed, and nobody sees it. Gives the picture, and {width, height, errors: [{source, message, url?}], timedOut}.`,
  inputSchema: z.object({
    file: z.string().describe("The file's ID, as workbooks.list() gives it in a script."),
    page: z.string().min(1).describe('The page, by its name or ID.'),
    width: z
      .number()
      .int()
      .min(MIN_WIDTH, WIDTH)
      .max(MAX_WIDTH, WIDTH)
      .optional()
      .describe(`The window's width, in CSS pixels: ${MIN_WIDTH} to ${MAX_WIDTH}.`),
  }),
  annotations: { readOnlyHint: true, openWorldHint: true },
};

type Args = z.infer<typeof RENDER_PAGE.inputSchema>;

export type RenderResult = {
  content: (
    { type: 'image'; data: string; mimeType: 'image/png' } | { type: 'text'; text: string }
  )[];
};

export type RenderDeps = {
  db: D1Database;
  actor: Actor;
  /** The app's address: where the browser opens the page. */
  origin: string;
  renderer: Renderer | undefined;
  /** The page, if the agent may read its file: else refused (`Refusal`), saying why. */
  find: (file: string, page: string) => Promise<{ file: FileEntry; tab: SheetInfo }>;
};

export function renderPage(deps: RenderDeps): (args: Args) => Promise<RenderResult> {
  return async (args) => {
    const { file, tab } = await deps.find(args.file, args.page);
    if (deps.renderer === undefined) {
      throw new Refusal(
        "Seeing pages isn't available on this server: its browser (Cloudflare's Browser Rendering) is not set up. A script gives the page's HTML (page.html).",
      );
    }
    const wait = await overLimit(
      deps.db,
      `render:${deviceOf(deps.actor)}`,
      RENDER_LIMIT,
      Date.now(),
    );
    if (wait !== undefined) {
      throw new Refusal(
        `Pages can be seen at most ${RENDER_LIMIT.max} times a minute: try again in ${wait} seconds.`,
      );
    }
    const width = args.width ?? DEFAULT_WIDTH;
    const key = await makeRenderKey(deps.db, { file: file.id, page: tab.id });
    const shot = await deps.renderer(`${deps.origin}/#/render/${key}`, width);
    if (shot.failed !== undefined) {
      throw new Refusal(`The page "${tab.name}" could not be shown: ${shot.failed}`);
    }
    const report = {
      width: shot.width,
      height: shot.height,
      errors: shot.errors,
      timedOut: shot.timedOut,
      ...(shot.address === undefined ? {} : { address: shot.address }),
    };
    return {
      content: [
        { type: 'image', data: shot.png, mimeType: 'image/png' },
        { type: 'text', text: JSON.stringify(report) },
      ],
    };
  };
}
