// Shared helpers for the tenant scripts. Node >= 22, no dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const ROOT = path.resolve(import.meta.dirname, '../..');
const TENANTS_FILE = path.join(ROOT, 'scripts/tenants/tenants.json');
const SECRETS_FILE = path.join(ROOT, '.env.tenants');
const SUPABASE_BIN = path.join(ROOT, 'node_modules/.bin/supabase');

export function parseArgs(argv = process.argv.slice(2)) {
  const args = { flags: new Set(), only: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--only') args.only = argv[(i += 1)];
    else if (argv[i].startsWith('--')) args.flags.add(argv[i].slice(2));
  }
  return args;
}

export function readEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(
    fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#') && line.includes('='))
      .map((line) => {
        const i = line.indexOf('=');
        return [line.slice(0, i).trim(), line.slice(i + 1).trim().replace(/^["']|["']$/g, '')];
      })
  );
}

export const secrets = { ...readEnvFile(SECRETS_FILE), ...process.env };

export function loadTenants({ only } = {}) {
  if (!fs.existsSync(TENANTS_FILE)) {
    fail(`Missing ${path.relative(ROOT, TENANTS_FILE)}. Copy tenants.example.json and fill it in.`);
  }
  const tenants = JSON.parse(fs.readFileSync(TENANTS_FILE, 'utf8'));
  const selected = only ? tenants.filter((t) => t.slug === only) : tenants;
  if (only && !selected.length) fail(`No tenant with slug "${only}"`);
  return selected;
}

export function dbUrlFor(tenant) {
  const key = tenant.dbUrlEnv ?? `TENANT_${tenant.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_DB_URL`;
  const url = secrets[key];
  if (!url) throw new Error(`${key} is not set in .env.tenants`);
  return url;
}

/** Runs the Supabase CLI. Secrets passed as args are masked in the log line. */
export function supabaseCli(args, { mask = [], env = {} } = {}) {
  const shown = args.map((a) => (mask.includes(a) ? '***' : a)).join(' ');
  console.log(`  $ supabase ${shown}`);
  const result = spawnSync(SUPABASE_BIN, args, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  return result.status === 0;
}

export function fail(message) {
  console.error(`\n✖ ${message}`);
  process.exit(1);
}

/** Runs `task` for each tenant in order. Stops at the first failure unless --continue. */
export function forEachTenant(tenants, task, { keepGoing = false } = {}) {
  const results = [];
  for (const tenant of tenants) {
    console.log(`\n▶ ${tenant.name} (${tenant.slug})`);
    let ok = false;
    try {
      ok = task(tenant);
    } catch (error) {
      console.error(`  ${error.message}`);
    }
    results.push({ tenant, ok });
    if (!ok && !keepGoing) break;
  }

  console.log('\nSummary');
  for (const { tenant, ok } of results) console.log(`  ${ok ? '✔' : '✖'} ${tenant.slug}`);
  const skipped = tenants.slice(results.length);
  for (const tenant of skipped) console.log(`  – ${tenant.slug} (skipped after a failure)`);

  if (results.some((r) => !r.ok)) process.exit(1);
}
