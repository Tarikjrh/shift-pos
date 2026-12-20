// Dev database commands against your own test Supabase project (instead of Docker).
//   yarn db:dev:status   applied vs pending migrations
//   yarn db:dev:push     apply pending migrations
//   yarn db:dev:test     run the pgTAP tests (each test file rolls back its changes)
//   yarn db:dev:query "select ..."   run one SQL statement
//   yarn db:dev:functions  deploy all Edge Functions (needs SUPABASE_ACCESS_TOKEN)
//
// Needs SUPABASE_DB_URL in .env or .env.local: the session pooler connection string from
// the project's Connect dialog. It has no VITE_ prefix, so it never reaches the browser bundle.
// NEVER point this at a client's database.
import path from 'node:path';

import { ROOT, fail, readEnvFile, supabaseCli } from './tenants/lib.mjs';

const env = {
  ...readEnvFile(path.join(ROOT, '.env')),
  ...readEnvFile(path.join(ROOT, '.env.local')),
  ...process.env,
};

if (process.argv[2] === 'functions') {
  const ref = (env.VITE_SUPABASE_URL ?? '').match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1];
  if (!ref) fail('VITE_SUPABASE_URL must be https://<project-ref>.supabase.co');
  if (!env.SUPABASE_ACCESS_TOKEN) {
    fail('SUPABASE_ACCESS_TOKEN is not set in .env (Supabase dashboard > Account > Access Tokens)');
  }
  process.exit(
    supabaseCli(['functions', 'deploy', `--remote=${ref}`, '--use-api', '--yes'], {
      env: { SUPABASE_ACCESS_TOKEN: env.SUPABASE_ACCESS_TOKEN },
    })
      ? 0
      : 1
  );
}

const dbUrl = env.SUPABASE_DB_URL;
if (!dbUrl) fail('SUPABASE_DB_URL is not set in .env or .env.local (see .env.example)');

if (/@db\.[a-z0-9]+\.supabase\.co/.test(dbUrl)) {
  console.warn(
    '⚠ SUPABASE_DB_URL is the direct connection (db.<ref>.supabase.co), which is IPv6-only.\n' +
      '  If it fails to connect, use the "Session pooler" string from the Connect dialog instead.\n'
  );
}

const target = `--remote=${dbUrl}`;
const commands = {
  status: ['migration', 'list', target],
  push: ['db', 'push', target, '--yes'],
  test: ['test', 'db', target, '--yes'],
  query: ['db', 'query', target, '--yes', process.argv[3] ?? ''],
};

if (process.argv[2] === 'query' && !process.argv[3]) fail('Usage: yarn db:dev:query "select 1"');

const command = commands[process.argv[2]];
if (!command) fail(`Usage: node scripts/dev-db.mjs <${Object.keys(commands).join('|')}>`);

process.exit(supabaseCli(command, { mask: [target] }) ? 0 : 1);
