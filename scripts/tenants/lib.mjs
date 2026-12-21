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
        return [
          line.slice(0, i).trim(),
          line
            .slice(i + 1)
            .trim()
            .replace(/^["']|["']$/g, ''),
        ];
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
  const key =
    tenant.dbUrlEnv ?? `TENANT_${tenant.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_DB_URL`;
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

// ----------------------------------------------------------------------
// Querying a tenant database through the Supabase CLI (no extra dependencies)

function runCliJson(args, timeoutMs) {
  const result = spawnSync(SUPABASE_BIN, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
  });
  if (result.error) {
    const timedOut = result.error.code === 'ETIMEDOUT';
    return {
      status: 1,
      json: null,
      timedOut,
      stderr: timedOut ? `no answer within ${timeoutMs / 1000}s` : result.error.message,
    };
  }
  const out = result.stdout ?? '';
  const start = out.indexOf('{');
  let json = null;
  try {
    json = start >= 0 ? JSON.parse(out.slice(start)) : null;
  } catch {
    json = null;
  }
  return { status: result.status, json, stderr: result.stderr ?? '' };
}

/** Runs one read-only SQL statement and returns its rows. Throws with the database's message. */
export function dbQuery(dbUrl, sql) {
  const cli = ['db', 'query', `--remote=${dbUrl}`, '--read-only', '--output-format', 'json', sql];
  // The CLI's connection through the session pooler sometimes stalls: give up and try once more.
  let run = runCliJson(cli, 90 * 1000);
  if (run.timedOut) run = runCliJson(cli, 90 * 1000);
  const { status, json, stderr } = run;
  if (status !== 0 || !json?.rows) {
    throw new Error(json?.error?.message ?? (stderr.trim() || 'query failed'));
  }
  return json.rows;
}

/**
 * Runs one SQL statement from a file (not read-only). Returns { ok, message }.
 * Used for the migration dry run, whose single DO statement always ends in an error.
 */
export function dbExecFile(dbUrl, file) {
  const { status, json, stderr } = runCliJson(
    ['db', 'query', `--remote=${dbUrl}`, '--yes', '--output-format', 'json', '-f', file],
    20 * 60 * 1000
  );
  return { ok: status === 0, message: json?.error?.message ?? stderr.trim() };
}

/** Migrations in supabase/migrations: [{ version, name, file }], oldest first. */
export function localMigrations() {
  const dir = path.join(ROOT, 'supabase/migrations');
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d{14}_.+\.sql$/.test(f))
    .sort()
    .map((f) => ({ version: f.slice(0, 14), name: f.slice(15, -4), file: path.join(dir, f) }));
}

/** Versions recorded in a database's migration history. */
export function appliedVersions(dbUrl) {
  return dbQuery(
    dbUrl,
    'select version from supabase_migrations.schema_migrations order by version'
  ).map((r) => r.version);
}

// ----------------------------------------------------------------------
// Targets: the tenants, plus the dev project (from .env) as the reference

const devEnv = {
  ...readEnvFile(path.join(ROOT, '.env')),
  ...readEnvFile(path.join(ROOT, '.env.local')),
};

/** The dev project as a target, or null when .env has no SUPABASE_DB_URL. */
export function devTarget() {
  if (!devEnv.SUPABASE_DB_URL) return null;
  return {
    slug: 'dev',
    name: 'Dev project (.env)',
    dev: true,
    projectRef:
      (devEnv.VITE_SUPABASE_URL ?? '').match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1] ?? null,
    dbUrl: devEnv.SUPABASE_DB_URL,
    apiUrl: devEnv.VITE_SUPABASE_URL,
    anonKey: devEnv.VITE_SUPABASE_ANON_KEY,
  };
}

/** Tenants from tenants.json as targets (with their database URL resolved, or the error). */
export function tenantTargets(opts) {
  if (opts?.only === 'dev') return [];
  if (!fs.existsSync(TENANTS_FILE)) {
    if (opts?.only) fail(`No ${path.relative(ROOT, TENANTS_FILE)}, so no tenant "${opts.only}".`);
    console.log(`(No ${path.relative(ROOT, TENANTS_FILE)} yet: only the dev project.)`);
    return [];
  }
  return loadTenants(opts).map((t) => {
    let dbUrl = null;
    let dbError = null;
    try {
      dbUrl = dbUrlFor(t);
    } catch (error) {
      dbError = error.message;
    }
    return { ...t, dbUrl, dbError };
  });
}

// ----------------------------------------------------------------------
// Supabase Management API (needs SUPABASE_ACCESS_TOKEN; scopes decide what it may read)

export async function managementGet(apiPath) {
  const token = secrets.SUPABASE_ACCESS_TOKEN ?? devEnv.SUPABASE_ACCESS_TOKEN;
  if (!token) return { ok: false, error: 'SUPABASE_ACCESS_TOKEN not set' };
  try {
    const res = await fetch(`https://api.supabase.com/v1${apiPath}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const missing = data?.error?.missing_permissions;
      return {
        ok: false,
        error: missing?.length
          ? `token needs ${missing.join(', ')}`
          : (data?.message ?? `HTTP ${res.status}`),
      };
    }
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}
