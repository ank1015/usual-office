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

## What CI does

`apps/server/deploy-config.ts` makes `wrangler.deploy.json` from `wrangler.jsonc` and these
variables, and CI deploys with it:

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
answer to `POST /api/auth/start` (the browser's network panel shows it).
