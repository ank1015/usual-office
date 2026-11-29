# apps/server: the server

One Cloudflare Worker (decision `docs/decisions/0010-server.md`). Cloudflare serves the built
app (`../web/dist`) as static files; only `/api` runs this code. Accounts, sessions and codes
are in D1.

| File               | What it is                                                                 |
| ------------------ | -------------------------------------------------------------------------- |
| `src/index.ts`     | The Worker: the API's routes.                                              |
| `src/auth.ts`      | Signing in with a code, sessions, signing out; the limits.                 |
| `src/mail.ts`      | Sending a code (Cloudflare's Email Service), and the test hook.            |
| `src/rateLimit.ts` | Counts per key in fixed windows, in D1.                                    |
| `migrations/`      | The database's tables, applied in order by wrangler. The users' data.      |
| `wrangler.jsonc`   | The Worker, for local runs and tests: a local database, no email.          |
| `deploy-config.ts` | Makes the deploy's config from it, with what is set up on Cloudflare.      |
| `test/`            | The routes' tests: the Worker in workerd, through wrangler's test harness. |
| `e2e/`             | Browser tests of the app served by `wrangler dev` with the API.            |

## The API

Every answer is JSON and `Cache-Control: no-store`; a refusal is `{ "error": "<code>" }`, with
a code the app matches on (`src/http.ts`), which never changes once shipped.

| Route                     | Takes           | Gives                                                  |
| ------------------------- | --------------- | ------------------------------------------------------ |
| `POST /api/auth/start`    | `{email}`       | `{ok}`: a code is sent. 400, 429 (`Retry-After`), 503. |
| `POST /api/auth/verify`   | `{email, code}` | `{account}` and the session cookie. 400, 401, 429.     |
| `GET /api/me`             | the cookie      | `{account}`, or 401 `signed_out`.                      |
| `POST /api/auth/sign-out` | the cookie      | `{ok}`, and the cookie cleared.                        |

## Rules

- **Only JSON from this site's own pages.** A POST is read only as `application/json`, and one
  whose `Origin` is another site is refused: with the SameSite cookie, that is what stops
  another site acting for a signed-in person.
- **Nothing that signs anyone in is kept as it is.** Codes, session tokens and (later) link
  tokens are kept as SHA-256 hashes, and compared in constant time.
- **A count that limits is changed in the statement that reads it** (`UPDATE … RETURNING`), so
  that requests at the same time cannot all slip under it.
- **Migrations are the users' data.** One on `main` is never edited; a change is a new file.
  It must work with the code already deployed: CI applies it, then deploys the code.
- **No code is ever returned by a Worker that can send email.** The test hook (`DEV_CODES=on`)
  works only with no email binding, and is never in a deploy's config.
- The app works with no server: a route the app calls fails as the network does when the
  server is not there (`vite preview`, offline), and the app shows it as such.

## Recipes

**Add a route**: its function (in `src/auth.ts`, or a file of its own), its entry in `ROUTES`
(`src/index.ts`), its tests in `test/`, and its row above.

**Add a table or column**: a new file in `migrations/`, `NNNN_what.sql`; the tests apply it.

**Run it**: `pnpm build`, then `pnpm --filter @usual-office/server dev` (http://localhost:8787,
a local database, codes in the answer to `/api/auth/start`). Its tests: `pnpm vitest run
apps/server` and `pnpm playwright test --project server`.
