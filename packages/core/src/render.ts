// How render_page's browser and the app's render view talk (decision 0024, spec/pages/data.md,
// PAGES-RENDER-001): the server opens the app at `#/render/<key>`, in a browser of its own, and
// waits for the view to set `window.usualRender`, once the page has loaded and settled or the
// view stopped waiting. The view keeps it up to date after (errors that come later), so the server
// reads it again once it has taken the picture. This file is the only definition of it: the
// server (apps/server/src/render) and the app (apps/web/src/render) both use it.

/** The global the view sets. */
export const RENDER_SIGNAL = 'usualRender';

/** How long the view waits for the page to settle, from when it starts it. */
export const RENDER_WAIT_MS = 15_000;

/** Where a problem came from. */
export type RenderErrorSource =
  /** A script's error or unhandled rejection, or `usual.reportError`. */
  | 'script'
  /** A request the page's policy refused: a site the workbook does not allow (decision 0023). */
  | 'policy'
  /** A script, style, image, font or frame that did not load. */
  | 'load'
  /** A `fetch` that failed, or was answered with an error. */
  | 'network'
  /** The view could not show the page at all. */
  | 'render';

export type RenderError = { source: RenderErrorSource; message: string; url?: string };

/** What the view says. */
export type RenderSignal = {
  /** The page's height, in CSS pixels: at least the window's. */
  height: number;
  errors: RenderError[];
  /** Whether it stopped waiting before the page settled. */
  timedOut: boolean;
  /** Why the page could not be shown at all (a key past its minute, a page taken out). */
  failed?: string;
};

/** The most problems the view says, so that a page failing in a loop does not flood it. */
export const MAX_RENDER_ERRORS = 50;
