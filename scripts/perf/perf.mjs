// Performance tests on a throwaway Supabase project filled with a year of a busy shop.
//   yarn perf:seed [--scale 1] [--dry-run]   apply migrations, then fill it (seed.sql)
//   yarn perf:measure [--runs 5] [--only sales] [--try m.sql]   time the app's heavy reads (measure.sql);
//     --try applies a candidate migration first, inside the rolled-back transaction
//   yarn perf:explain "select ..." [--try m.sql]   EXPLAIN ANALYZE one query as the perf admin
//   yarn perf:clean   remove everything the seed added
//
// Needs PERF_DB_URL in .env or .env.local: the session pooler connection string of a project
// made for this. Or --dev to use the dev project (SUPABASE_DB_URL) when it is a throwaway one.
// Every tenant's database is refused.
// Needs psql (brew install libpq). See scripts/perf/README.md.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { ROOT, fail, secrets, readEnvFile, supabaseCli } from '../tenants/lib.mjs';

const env = {
  ...readEnvFile(path.join(ROOT, '.env')),
  ...readEnvFile(path.join(ROOT, '.env.local')),
  ...process.env,
};

const useDev = process.argv.includes('--dev');
const dbUrl = useDev ? env.SUPABASE_DB_URL : env.PERF_DB_URL;
if (!dbUrl) {
  fail(
    useDev
      ? 'SUPABASE_DB_URL is not set'
      : 'PERF_DB_URL is not set in .env or .env.local (see scripts/perf/README.md), or pass --dev'
  );
}

// never a database that matters
const hostOf = (url) => {
  try {
    const u = new URL(url);
    return `${u.username}@${u.hostname}:${u.port}/${u.pathname}`;
  } catch {
    return url;
  }
};
const protectedUrls = [
  ...(useDev ? [] : [env.SUPABASE_DB_URL]),
  ...Object.entries(secrets)
    .filter(([key]) => /^TENANT_.+_DB_URL$/.test(key))
    .map(([, value]) => value),
].filter(Boolean);
if (protectedUrls.some((url) => hostOf(url) === hostOf(dbUrl))) {
  fail('That is a tenant (or the dev project: pass --dev if it is a throwaway one).');
}

const psqlBin = ['/opt/homebrew/opt/libpq/bin/psql', '/usr/local/opt/libpq/bin/psql', 'psql'].find(
  (bin) => bin === 'psql' || fs.existsSync(bin)
);

function psql(args) {
  const run = spawnSync(psqlBin, [dbUrl, '-X', '-q', '-P', 'pager=off', ...args], {
    stdio: 'inherit',
  });
  if (run.error) fail(`Could not run psql (${run.error.message}). Install it: brew install libpq`);
  return run.status === 0;
}

const [command, ...rest] = process.argv.slice(2).filter((a) => a !== '--dev');
// --name value, or --flag
const args = {};
for (let i = 0; i < rest.length; i += 1) {
  if (rest[i].startsWith('--')) {
    const next = rest[i + 1];
    args[rest[i].slice(2)] = next !== undefined && !next.startsWith('--') ? rest[(i += 1)] : true;
  }
}
const here = path.join(ROOT, 'scripts/perf');

if (command === 'seed') {
  console.log('Applying migrations…');
  if (!supabaseCli(['db', 'push', `--remote=${dbUrl}`, '--yes'], { mask: [`--remote=${dbUrl}`] }))
    process.exit(1);
  console.log(
    `Filling the database (scale ${args.scale ?? 1}${args['dry-run'] ? ', dry run' : ''})…`
  );
  const vars = ['-v', `scale=${args.scale ?? 1}`, ...(args['dry-run'] ? ['-v', 'dry_run=1'] : [])];
  process.exit(psql([...vars, '-f', path.join(here, 'seed.sql')]) ? 0 : 1);
}

if (command === 'clean') {
  process.exit(psql(['-f', path.join(here, 'clean.sql')]) ? 0 : 1);
}

if (command === 'measure') {
  const vars = ['-v', `runs=${args.runs ?? 5}`, '-v', `only=${args.only ?? ''}`];
  if (args.try) vars.push('-v', `try=${path.resolve(args.try)}`);
  process.exit(psql([...vars, '-f', path.join(here, 'measure.sql')]) ? 0 : 1);
}

if (command === 'explain') {
  const tryIndex = rest.indexOf('--try');
  const tryFile = tryIndex >= 0 ? path.resolve(rest.splice(tryIndex, 2)[1]) : null;
  const sql = rest.join(' ');
  if (!sql) fail('Usage: yarn perf:explain "select ..."');
  const script = `
begin;
${tryFile ? `\\i '${tryFile}'` : ''}
select set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated',
  'app_permissions', (select permissions from public.roles where key = 'admin'),
  'location_ids', (select array_agg(id) from public.locations where code like 'P__'),
  'staff_id', (select id from public.staff where first_name = 'Perf' and last_name = 'Admin'))::text, true) \\g /dev/null
set local role authenticated;
explain (analyze, buffers, verbose off, costs off) ${sql.replace(/;\s*$/, '')};
rollback;`;
  const file = path.join(os.tmpdir(), `shiftpos-perf-explain-${process.pid}.sql`);
  fs.writeFileSync(file, script);
  const ok = psql(['-f', file]);
  fs.rmSync(file, { force: true });
  process.exit(ok ? 0 : 1);
}

fail('Usage: node scripts/perf/perf.mjs <seed|measure|explain|clean> [--dev]');
