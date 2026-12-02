// The MCP tools (decision 0027): `run`, which runs an agent's script against the scripts' API
// (src/mcp/run.ts), and `render_page`, a picture of a page (src/mcp/render.ts). Who may open
// which file is `WorkbookAccess`'s; every change is one envelope per workbook, credited to the
// agent for its person (src/mcp/actor.ts).

import { McpServer } from '@modelcontextprotocol/server';
import type { SheetInfo, Workbook } from '@usual-office/core';
import { z } from 'zod';

import type { Actor } from './actor.ts';
import type { OpenWorkbook, WorkbookAccess } from './access.ts';
import { Refusal } from './refusal.ts';
import { RENDER_PAGE, renderPage } from './render.ts';
import { RoomsUnavailable } from './room.ts';
import { runTool } from './run.ts';
import { LIMITS } from './sandbox.ts';
import { guide } from '@usual-office/sdk';
import type { Renderer } from '../render/browser.ts';

type Result = { content: { type: 'text'; text: string }[]; isError?: boolean };

function refused(message: string): Result {
  return { content: [{ type: 'text', text: message }], isError: true };
}

/** Runs a tool, its refusals (and the engine's) answered as tool errors that say why. */
function guarded<A, R>(run: (args: A) => Promise<R>): (args: A) => Promise<R | Result> {
  return async (args) => {
    try {
      return await run(args);
    } catch (error) {
      if (error instanceof Refusal || error instanceof RoomsUnavailable)
        return refused(error.message);
      if (error instanceof Error && error.name === 'CoreError') {
        return refused(`${error.message} [${(error as Error & { code: string }).code}]`);
      }
      throw error;
    }
  };
}

/** The page named (by ID, or name without case). */
function pageOf(workbook: Workbook, page: string): SheetInfo {
  const tabs = workbook.sheets();
  const found =
    tabs.find((s) => s.id === page) ??
    tabs.find((s) => s.name.toLowerCase() === page.toLowerCase());
  if (found === undefined) {
    const pages = tabs.filter((s) => s.kind === 'html');
    throw new Refusal(
      pages.length === 0
        ? `There is no page "${page}", nor any page: a script makes one (wb.addPage).`
        : `There is no page "${page}". The pages are: ${pages.map((s) => `"${s.name}"`).join(', ')}.`,
    );
  }
  if (found.kind !== 'html') {
    throw new Refusal(`"${found.name}" is a sheet, not an HTML page.`);
  }
  return found;
}

/** The top-left cell, as a range: where an agent looking at a page is shown, as it has no cells. */
const ORIGIN = { startRow: 0, startCol: 0, endRow: 0, endCol: 0 };

/** The tools, for an agent acting as `actor`. */
export function mcpServer(
  db: D1Database,
  access: WorkbookAccess,
  actor: Actor,
  render: { origin: string; renderer: Renderer | undefined } = {
    origin: '',
    renderer: undefined,
  },
): McpServer {
  const server = new McpServer(
    { name: 'usual-office', title: 'Usual Office', version: '1.0.0' },
    {
      instructions:
        'Workbooks in Usual Office, a spreadsheet app like Excel: sheets of cells, and HTML pages. Work in them by running a script with run (help() in a script gives the API); see a page as people do with render_page. Your changes are shown live to people who have the file open, credited to you for the person you act for.',
    },
  );

  async function open(file: string): Promise<OpenWorkbook> {
    const workbook = await access.open(actor, file);
    if (workbook === undefined) {
      throw new Refusal(
        `There is no file "${file}" that this agent may open. workbooks.list() in a script gives them.`,
      );
    }
    return workbook;
  }

  server.registerTool(
    'run',
    {
      title: 'Run a script',
      description: guide('run'),
      inputSchema: z.object({
        script: z
          .string()
          .describe(
            `JavaScript: the body of an async function (await and return at its top). At most ${LIMITS.scriptChars.toLocaleString('en')} characters.`,
          ),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    (async ({ script }: { script: string }) =>
      runTool({ db, access, actor, origin: render.origin }, script)) as never,
  );

  // A picture of a page (src/mcp/render.ts): its answer is an image, not JSON.
  server.registerTool(
    'render_page',
    RENDER_PAGE,
    guarded(
      renderPage({
        db,
        actor,
        ...render,
        async find(file, page) {
          const workbook = await open(file);
          const tab = await workbook.read((book) => pageOf(book, page));
          await workbook.readAt(tab.id, [ORIGIN]);
          return { file: workbook.file, tab };
        },
      }),
    ) as never,
  );

  return server;
}
