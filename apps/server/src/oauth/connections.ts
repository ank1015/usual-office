// The agents a person has connected (OAuth grants), as the person sees and stops them:
//
//   GET  /api/agents          {agents: [{id, name, connectedAt, lastUsedAt}]}, newest first
//   POST /api/agents/revoke   {id}: stops it at once (its row goes; then its grant in KV)
//
// The provider's grants and tokens are in KV, which is read from a copy near each request and
// can lag. So the row here is what says an agent may act: every request to /mcp checks it.

import type { AgentBrand } from '@usual-office/core/protocol';
import type { Env } from '../env.ts';
import { failure, json, readBody } from '../http.ts';
import { type GrantProps, serversFor } from './server.ts';
import { signedIn } from './session.ts';

/** An https client ID is a metadata document's, shared by every install of the client. */
function isMetadataDocument(clientId: string): boolean {
  return clientId.startsWith('https://');
}

/** A new connection, for a grant about to be made; for a registered client, it replaces theirs. */
export async function addConnection(
  db: D1Database,
  accountId: string,
  clientId: string,
  clientName: string,
  /** Claude's or ChatGPT's for sure (`brand.ts`), or neither. */
  brand: AgentBrand | undefined,
): Promise<GrantProps> {
  const id = crypto.randomUUID();
  const insert = db
    .prepare(
      `INSERT INTO agent_connections (id, account_id, client_id, client_name, created_at, brand)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    )
    .bind(id, accountId, clientId, clientName.slice(0, 200), Date.now(), brand ?? null);
  // The provider revokes a registered client's earlier grants for the person when it makes the
  // new one (not a metadata document client's, which may be another device's): so go their rows.
  const replaced = isMetadataDocument(clientId)
    ? []
    : [
        db
          .prepare('DELETE FROM agent_connections WHERE account_id = ?1 AND client_id = ?2')
          .bind(accountId, clientId),
      ];
  await db.batch([...replaced, insert]);
  return { connection: id };
}

/** Forgets a connection that was never granted (completing the authorization failed). */
export async function dropConnection(db: D1Database, id: string): Promise<void> {
  await db.prepare('DELETE FROM agent_connections WHERE id = ?1').bind(id).run();
}

export async function listAgents(request: Request, _env: Env, db: D1Database): Promise<Response> {
  const account = await signedIn(request, db);
  if (account === undefined) return failure(401, 'signed_out');
  const { results } = await db
    .prepare(
      `SELECT id, client_name, created_at, last_used_at FROM agent_connections
       WHERE account_id = ?1 ORDER BY created_at DESC`,
    )
    .bind(account.id)
    .all<{ id: string; client_name: string; created_at: number; last_used_at: number | null }>();
  return json({
    agents: results.map((row) => ({
      id: row.id,
      name: row.client_name,
      connectedAt: row.created_at,
      lastUsedAt: row.last_used_at,
    })),
  });
}

export async function revokeAgent(request: Request, env: Env, db: D1Database): Promise<Response> {
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const account = await signedIn(request, db);
  if (account === undefined) return failure(401, 'signed_out');
  const id = body['id'];
  if (typeof id !== 'string') return failure(400, 'invalid_request');
  const removed = await db
    .prepare('DELETE FROM agent_connections WHERE id = ?1 AND account_id = ?2')
    .bind(id, account.id)
    .run();
  if (removed.meta.changes !== 1) return failure(404, 'not_found');
  // Refused already (the row is gone); its grant and tokens are removed too, so it cannot
  // refresh, and KV does not keep them until they expire.
  if (env.OAUTH_KV !== undefined) {
    const oauth = serversFor(new URL(request.url).origin).authorization.getOAuthApi(env);
    let cursor: string | undefined;
    do {
      const page = await oauth.listUserGrants(account.id, cursor === undefined ? {} : { cursor });
      for (const grant of page.items) {
        if ((grant.metadata as Partial<GrantProps> | undefined)?.connection === id) {
          await oauth.revokeGrant(grant.id, account.id);
        }
      }
      cursor = page.cursor;
    } while (cursor !== undefined);
  }
  return json({ ok: true });
}
