# The server, on Cloudflare: what to set up once

The server (`apps/server`, decision [0010](decisions/0010-server.md)) is deployed by CI with
the app, as one Worker. Until the steps below are done it is deployed without its API:
the app works as before, and **Sign in** says signing in isn't available (the API answers 503).

Nothing here is a secret kept in the repository. Codes, session tokens and link tokens are
random and kept only as hashes, so the server needs no secret of its own.

What the server keeps: accounts, sessions, files, who may open them (invitations, access), links
and guests in D1 (`apps/server/migrations/`); each file's workbook, its changes and its versions
in the file's room, a Durable Object (step 4). The files API and sharing are listed in
`apps/server/AGENTS.md`.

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
deploys the Worker bound to it. Pull requests have no preview for now (decision 0017), so the
preview database and KV are unused.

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
| `render_page`      | `{file, page, width?}` (320 to 1920; 1280)                         | a PNG, and `{width, height, errors, timedOut}`        |
| `operation_schema` | `{type}`                                                           | that operation's JSON Schema                          |

A change is one envelope, all or none; one the engine refuses, or a malformed operation, or a
change through a view-only link, is a tool error that says why, and changes nothing.

People with the file open see where the agent is (decision 0018): each tool that reads or writes
cells (all but `list_files`, `create_file`, `list_sheets` and `operation_schema`) moves its
cursor to the cells it read or changed, for a minute after its last tool call.

**Agent links**, made by a file's owner (the Share dialog's, when it has them):

| Route                          | Takes                  | Gives                                                 |
| ------------------------------ | ---------------------- | ----------------------------------------------------- |
| `GET /api/agent-links?file=`   | the session cookie     | `{links: [{id, role, label, createdAt, lastUsedAt}]}` |
| `POST /api/agent-links/create` | `{file, role, label?}` | `{link, token, endpoint}`, 201; the token only here   |
| `POST /api/agent-links/revoke` | `{id}`                 | `{ok}`                                                |

## 5. The rooms (Durable Objects)

Each file on the server has a room: a Durable Object of the class `WorkbookRoom`, with SQLite
storage, bound as `ROOMS` (decision [0013](decisions/0013-rooms-and-sharing.md)). Nothing is
created by hand: `wrangler deploy` makes the class from the `migrations` entry of
`apps/server/wrangler.jsonc` (`v1`, `new_sqlite_classes: ["WorkbookRoom"]`) the first time it
deploys it. SQLite-backed Durable Objects are on the Workers Free plan too.

- The API token (step 1) needs nothing more: deploying the Worker deploys its Durable Objects.
- **The first deploy with the rooms must be `wrangler deploy`** (production, from `main`):
  Cloudflare applies a Durable Object migration only on a deploy, never on `wrangler versions
upload`, which is how CI uploads a preview.
- **Previews.** Cloudflare makes no preview URLs for a Worker that has Durable Objects, so the
  preview step (`versions upload --preview-alias`) no longer gives one once the rooms are
  deployed. Until CI deploys previews another way (for example a Worker of their own per pull
  request, `wrangler deploy --name usual-office-pr-<number>`, with the preview database), a pull
  request has no preview address.
- A class is never renamed or removed by editing its migration: a new entry is added after it
  (`renamed_classes`, `deleted_classes`). Deleting a class deletes every file's workbook.

Signed-out use needs none of this: the rooms are reached only through the files API, which needs
the database (step 2).

## 6. Seeing pages (Browser Rendering)

`render_page` (decision [0024](decisions/0024-pages-change-cells-take-comments-and-are-seen.md))
opens the app in a browser of the server's own, Cloudflare's Browser Rendering (called Browser Run
in newer dashboards), bound as `BROWSER` (`"browser"` in `apps/server/wrangler.jsonc`), through
`@cloudflare/puppeteer`. Nothing is created by hand: the binding is the whole of it.

1. The account needs Browser Rendering, which the Workers Free and Paid plans both have; the Free
   plan's limits (browser time a day, browsers at once) are low, so heavy use of `render_page`
   wants Workers Paid. `render_page` takes at most 10 pictures a minute per agent, and each closes
   its browser when done.
2. CI's `CLOUDFLARE_API_TOKEN` may need **Account › Browser Rendering › Edit** to deploy the
   binding (not yet tried: add it, then check the first deploy with the binding).
3. Set the repository variable **`BROWSER_RENDERING`** to `on`.

The next deploy binds it. Without the variable there is no binding, and `render_page` says seeing
pages isn't available. The browser opens `https://<the address the agent reached>/#/render/<key>`:
a key good for a minute, for that page alone, read only (`render_keys` in D1, as a hash); the view
reads the workbook from `GET /api/render/<key>`, in memory, and saves nothing.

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

`render_page` runs locally too: wrangler runs the `browser` binding with a Chrome of its own,
which it downloads the first time (into its cache, `~/Library/Caches/.wrangler` on a Mac,
`~/.cache/.wrangler` on Linux, or `$XDG_CACHE_HOME/.wrangler`). With no network, the Chrome for
Testing that Playwright installed does instead: link its `chrome-<platform>` folder as
`<that cache>/chrome/<platform>-<version>/chrome-<platform>`, the version being miniflare's
`BROWSER_VERSION`.
