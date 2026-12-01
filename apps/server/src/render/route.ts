// GET /api/render/:key: the workbook a render key shows, for the app's render view
// (apps/web/src/render), which opens it in memory and shows the key's page alone. No account: the
// key is the access, for a minute (keys.ts). Read only: nothing here changes anything.

import type { Env } from '../env.ts';
import { failure, json } from '../http.ts';
import { storeFor } from '../mcp/access.ts';
import { loadEngine } from '../mcp/engine.ts';
import { RoomsUnavailable } from '../mcp/room.ts';
import { renderTarget } from './keys.ts';

const PATH = /^\/api\/render\/([^/]+)$/;

export function isRenderPath(pathname: string): boolean {
  return pathname.startsWith('/api/render/');
}

/**
 * `{page, version, file}`: the page's tab ID, how many changes the workbook has placed, and its
 * file as the order has placed it now (`Workbook.toJson`). 404 for a key that is none, or past its
 * minute, alike.
 */
export async function renderFile(request: Request, env: Env, db: D1Database): Promise<Response> {
  const match = PATH.exec(new URL(request.url).pathname);
  if (match === null) return failure(404, 'not_found');
  if (request.method !== 'GET') return failure(405, 'method_not_allowed', {}, { Allow: 'GET' });
  const target = await renderTarget(db, decodeURIComponent(match[1] ?? ''));
  if (target === undefined) return failure(404, 'not_found');
  loadEngine();
  try {
    const read = await storeFor(env).read(target.file, (workbook, version) => ({
      version,
      file: workbook.toJson(),
    }));
    return json({ page: target.page, ...read });
  } catch (error) {
    if (error instanceof RoomsUnavailable) return failure(503, 'unavailable');
    throw error;
  }
}
