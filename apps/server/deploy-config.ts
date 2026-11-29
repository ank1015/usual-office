// Makes the config a deploy uses, wrangler.deploy.json, from wrangler.jsonc and what has been
// set up on Cloudflare, which CI passes from the repository's GitHub variables
// (docs/server.md):
//
//   D1_DATABASE_ID    the D1 database's ID. Without it, the Worker is deployed with no
//                     database: the app works as before, and the API answers 503.
//   D1_DATABASE_NAME  its name, if not wrangler.jsonc's.
//   EMAIL_FROM        the address codes are sent from, on a domain set up for Cloudflare's
//                     Email Service. Without it, no email: signing in answers 503.
//
//   node deploy-config.ts && wrangler deploy --config wrangler.deploy.json

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { experimental_readRawConfig } from 'wrangler';

const here = import.meta.dirname;
const { rawConfig } = experimental_readRawConfig({ config: join(here, 'wrangler.jsonc') });
const id = process.env['D1_DATABASE_ID'] ?? '';
const name = process.env['D1_DATABASE_NAME'] ?? '';
const from = process.env['EMAIL_FROM'] ?? '';

const database = id !== '';
const email = database && from !== '';
const deployed = {
  ...rawConfig,
  d1_databases: database
    ? (rawConfig.d1_databases ?? []).map((db) => ({
        ...db,
        database_id: id,
        ...(name === '' ? {} : { database_name: name }),
      }))
    : [],
  ...(email
    ? { send_email: [{ name: 'EMAIL' }], vars: { ...rawConfig.vars, EMAIL_FROM: from } }
    : {}),
};

writeFileSync(join(here, 'wrangler.deploy.json'), `${JSON.stringify(deployed, null, 2)}\n`);
process.stdout.write(
  `wrangler.deploy.json: ${database ? `D1 database ${id}` : 'no database (the API answers 503)'}, ${
    email ? `codes sent from ${from}` : 'no email'
  }.\n`,
);
