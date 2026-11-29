# The server, on Cloudflare: what to set up once

The server (`apps/server`, decision [0010](decisions/0010-server.md)) is deployed by CI with
the app, as one Worker. Until the steps below are done it is deployed without its API:
the app works as before, and **Sign in** says signing in isn't available (the API answers 503).

Nothing here is a secret kept in the repository. Codes and session tokens are random and kept
only as hashes, so the server needs no secret of its own.

## 1. The API token

CI's `CLOUDFLARE_API_TOKEN` (decision 0007) also needs:

- **Account › D1 › Edit**: to apply the migrations;
- the **Email Sending** permission of Cloudflare's Email Service: to deploy the `send_email`
  binding (step 3).

## 2. The databases

```sh
pnpm --filter @usual-office/server exec wrangler d1 create usual-office
pnpm --filter @usual-office/server exec wrangler d1 create usual-office-preview   # optional
```

In the repository's **Settings › Secrets and variables › Actions › Variables** (variables, not
secrets: a database's ID is not one), set:

| Variable                 | Value                                                                        |
| ------------------------ | ---------------------------------------------------------------------------- |
| `D1_DATABASE_ID`         | The `database_id` of `usual-office`: production's.                           |
| `D1_PREVIEW_DATABASE_ID` | The `database_id` of `usual-office-preview`, for previews. Without it, none. |

The next deploy applies the migrations (`apps/server/migrations/`) to the database, then
deploys the Worker bound to it. Previews never use production's database: without
`D1_PREVIEW_DATABASE_ID` they have no API. Every pull request's migrations are applied to the
preview database, so a migration that is changed or dropped before it reaches `main` stays
there: recreate the preview database to clear it.

## 3. Sending the codes

1. In Cloudflare's dashboard, **Email Service** (Email Sending): add a domain of the account
   to send from, and let it add the DNS records it asks for (SPF, DKIM, DMARC).
2. Set the repository variable **`EMAIL_FROM`** to the address to send from, on that domain
   (for example `codes@<the domain>`).

The next deploy binds the Email Service as `EMAIL` and sends codes from that address. Without
`EMAIL_FROM` (or without a database), there is no email binding, and asking for a code
answers 503.

## 4. Agents signing in (OAuth for MCP)

Agents reach workbooks through `/mcp` (below). With an agent link they need nothing more. For a
person to connect Claude with their own sign-in (OAuth, decision
[0014](decisions/0014-agents-signing-in.md)), the OAuth provider needs a KV namespace:

```sh
pnpm --filter @usual-office/server exec wrangler kv namespace create usual-office-oauth
pnpm --filter @usual-office/server exec wrangler kv namespace create usual-office-oauth-preview   # optional
```

Set the repository variables:

| Variable              | Value                                                                     |
| --------------------- | ------------------------------------------------------------------------- |
| `OAUTH_KV_ID`         | The `id` of `usual-office-oauth`: production's.                           |
| `OAUTH_PREVIEW_KV_ID` | The `id` of `usual-office-oauth-preview`, for previews. Without it, none. |

and give CI's `CLOUDFLARE_API_TOKEN` **Account › Workers KV Storage › Edit**, to deploy the
binding. The next deploy binds it as `OAUTH_KV`. Without it, `/authorize`, `/oauth/*` and the
authorization server's metadata answer 503, and only agent links work. Nothing else is needed:
the provider keeps only hashes of tokens, and the Worker has no secret of its own. The Worker's
`global_fetch_strictly_public` flag (in `wrangler.jsonc`) is what lets it fetch a client's
metadata document safely, from the public internet only.

## The MCP endpoint

`https://usualoffice.com/mcp` (and each preview's `/mcp`): MCP's streamable HTTP, protocol
revisions 2024-11-05 to 2026-07-28, served statelessly. An agent acts for a person (0009): its
changes are credited to it, for them ("Claude (for sam@example.com)").

**In Claude (claude.ai, the desktop and mobile apps):** Settings › Connectors › Add custom
connector, with the URL `https://usualoffice.com/mcp`; then Connect. A Usual Office page asks for
the email and the code sent to it, then whether to allow Claude. Connected agents, in the
account menu of the app, lists it, with Revoke.

**In Claude Code:**

```sh
claude mcp add --transport http usual-office https://usualoffice.com/mcp
```

then `/mcp` in Claude Code, which opens the same sign-in in the browser. With an agent link
instead (no sign-in; one file):

```sh
claude mcp add --transport http usual-office-budget https://usualoffice.com/mcp \
  --header "Authorization: Bearer uoa_…"
```

**Its tools:**

| Tool               | Takes                                                              | Gives                                                 |
| ------------------ | ------------------------------------------------------------------ | ----------------------------------------------------- |
| `list_files`       | nothing                                                            | `{files: [{id, name, owner, role, updatedAt}]}`       |
| `create_file`      | `{name}`                                                           | `{file}`; not with an agent link                      |
| `list_sheets`      | `{file}`                                                           | `{sheets: [{id, name, hidden, used}]}`                |
| `read_range`       | `{file, range, sheet?, include?}` (`A1:D20`, `Sheet2!B3`, `A:C`)   | `{sheet, range, values?, formulas?, formats?, text?}` |
| `sheet_summary`    | `{file, sheet?}`                                                   | one sheet's summary, or `{sheets}`                    |
| `find`             | `{file, text, sheet?, look_in?, match_case?, whole_cell?, limit?}` | `{matches: [{sheet, cell, value, formula?}], more}`   |
| `set_values`       | `{file, anchor, values, sheet?}`: rows of inputs from a cell       | `{applied, version}`                                  |
| `insert_rows`      | `{file, before, count?, sheet?}` (row numbers from 1)              | `{applied, version}`                                  |
| `delete_rows`      | `{file, from, to?, sheet?}`                                        | `{applied, version}`                                  |
| `apply_operations` | `{file, operations}`: operations, checked against `op.schema.json` | `{applied, version}`                                  |
| `operation_schema` | `{type}`                                                           | that operation's JSON Schema                          |

A change is one envelope, all or none; one the engine refuses, or a malformed operation, or a
change through a view-only link, is a tool error that says why, and changes nothing.

**Agent links**, made by a file's owner (the Share dialog's, when it has them):

| Route                          | Takes                  | Gives                                                 |
| ------------------------------ | ---------------------- | ----------------------------------------------------- |
| `GET /api/agent-links?file=`   | the session cookie     | `{links: [{id, role, label, createdAt, lastUsedAt}]}` |
| `POST /api/agent-links/create` | `{file, role, label?}` | `{link, token, endpoint}`, 201; the token only here   |
| `POST /api/agent-links/revoke` | `{id}`                 | `{ok}`                                                |

## What CI does

`apps/server/deploy-config.ts` makes `wrangler.deploy.json` from `wrangler.jsonc` and these
variables (`OAUTH_KV_ID` is given `OAUTH_PREVIEW_KV_ID` for a preview), and CI deploys with it:

```sh
node deploy-config.ts
wrangler d1 migrations apply DB --remote --config wrangler.deploy.json   # with a database
wrangler deploy --config wrangler.deploy.json                            # production
wrangler versions upload --config wrangler.deploy.json --preview-alias pr-<number>   # a preview
```

`DEV_CODES`, the test hook that returns codes instead of sending them, is never in a deploy's
config; and a Worker with email never returns a code, whatever it is given.

## Locally

```sh
pnpm build                                  # the app, into apps/web/dist
pnpm --filter @usual-office/server dev      # the app and the API at http://localhost:8787
```

It runs with a local database in `apps/server/.wrangler/` and no email: the code is in the
answer to `POST /api/auth/start` (the browser's network panel shows it). Agents' workbooks are
kept in its memory (`WORKBOOKS=memory`), and `/mcp` is at http://localhost:8787/mcp:
`claude mcp add --transport http usual-office-local http://localhost:8787/mcp`.
