// The keys render_page's browser opens a page with (decision 0024): random, good for one minute,
// for one page of one file, read only. Made only after the agent was found to be allowed to read
// the file; the browser needs no account. Kept as SHA-256 hashes, as every token is.

import { randomToken, sha256Hex } from '../crypto.ts';

/** How long a key opens its page. */
export const KEY_LIFETIME = 60_000;

/** What a key shows: a page (its tab's ID) of a file. */
export type RenderTarget = { file: string; page: string };

/** A key is `randomToken()`'s: 32 bytes as URL-safe base64. Anything else is no key. */
const KEY = /^[A-Za-z0-9_-]{43}$/;

/** A new key for `target`, good until a minute from `now`. Keys past their time go. */
export async function makeRenderKey(
  db: D1Database,
  target: RenderTarget,
  now = Date.now(),
): Promise<string> {
  const key = randomToken();
  await db.batch([
    db.prepare('DELETE FROM render_keys WHERE expires_at <= ?1').bind(now),
    db
      .prepare(
        'INSERT INTO render_keys (key_hash, file_id, page_id, expires_at) VALUES (?1, ?2, ?3, ?4)',
      )
      .bind(await sha256Hex(key), target.file, target.page, now + KEY_LIFETIME),
  ]);
  return key;
}

/** What `key` shows, if it is one and still good at `now`. */
export async function renderTarget(
  db: D1Database,
  key: string,
  now = Date.now(),
): Promise<RenderTarget | undefined> {
  if (!KEY.test(key)) return undefined;
  const row = await db
    .prepare('SELECT file_id, page_id FROM render_keys WHERE key_hash = ?1 AND expires_at > ?2')
    .bind(await sha256Hex(key), now)
    .first<{ file_id: string; page_id: string }>();
  return row === null ? undefined : { file: row.file_id, page: row.page_id };
}
