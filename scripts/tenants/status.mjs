// Version and health report for every tenant (and the dev project, as the reference).
//   yarn tenants:status                  all tenants + dev
//   yarn tenants:status --only acme      one tenant ("dev" = only the dev project)
//   yarn tenants:status --no-dev         leave the dev project out
//   yarn tenants:status --json           machine-readable
//
// Per target:
//   database   migration level (pending / unknown migrations), a schema fingerprint per kind
//              of object (functions, tables, views, constraints, indexes, triggers, policies,
//              grants) compared with dev or the other tenants on the same version, the business
//   web        /tenant.json of the tenant's site points at this project
//   API        public sign-ups off, only public schemas exposed, signed-out users can't read
//              tables (public endpoints, with the public key from /tenant.json)
//   project    Edge Functions deployed; auth hook, JWT expiry, SMTP, backups / PITR when the
//              access token's scopes allow (else shown as unknown)
// Read-only: changes nothing anywhere. Exits 1 when a check fails.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';

import {
  ROOT,
  dbQuery,
  parseArgs,
  devTarget,
  managementGet,
  tenantTargets,
  localMigrations,
} from './lib.mjs';

const args = parseArgs();
const asJson = args.flags.has('json');
const REPORT_SQL = fs
  .readFileSync(path.join(ROOT, 'scripts/tenants/report.sql'), 'utf8')
  .replace(/^--.*$/gm, '')
  .trim();
const local = localMigrations();
const localVersions = new Set(local.map((m) => m.version));
const latestLocal = local.at(-1)?.version;
const functionsDir = path.join(ROOT, 'supabase/functions');
const localFunctions = fs
  .readdirSync(functionsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
  .map((d) => d.name);

const dev = args.flags.has('no-dev') ? null : devTarget();
const targets = [
  ...(dev && (!args.only || args.only === 'dev') ? [dev] : []),
  ...tenantTargets(args),
];

// ----------------------------------------------------------------------

async function getJson(url, headers = {}) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    return { status: res.status, data };
  } catch (error) {
    return { status: 0, error: error.message };
  }
}

async function inspect(target) {
  const r = { slug: target.slug, name: target.name, dev: !!target.dev, checks: [] };
  const check = (area, level, text) => r.checks.push({ area, level, text });

  // database
  if (!target.dbUrl) {
    check('database', 'fail', target.dbError ?? 'no database URL');
  } else {
    try {
      r.db = dbQuery(target.dbUrl, REPORT_SQL)[0].report;
      r.db = typeof r.db === 'string' ? JSON.parse(r.db) : r.db;
    } catch (error) {
      let empty = false;
      try {
        empty = !dbQuery(target.dbUrl, `select to_regclass('public.business') is not null as ok`)[0]
          .ok;
      } catch {
        /* unreachable: reported below */
      }
      check(
        'database',
        empty ? 'warn' : 'fail',
        empty ? 'empty database: no migrations yet (yarn tenants:migrate)' : error.message
      );
    }
  }

  if (r.db) {
    const versions = r.db.versions ?? [];
    const unknown = versions.filter((v) => !localVersions.has(v));
    const pending = local.filter((m) => !versions.includes(m.version));
    r.version = versions.at(-1) ?? null;
    r.pending = pending.map((m) => `${m.version}_${m.name}`);
    if (unknown.length)
      check(
        'migrations',
        'fail',
        `not in this repo: ${unknown.join(', ')} (pull, or see RUNBOOK.md)`
      );
    if (pending.length)
      check(
        'migrations',
        'warn',
        `${versions.length} applied, ${pending.length} pending: ${r.pending.join(', ')}`
      );
    else check('migrations', 'ok', `${versions.length} applied, up to date (${r.version})`);

    // app errors reported in the last day (app_errors, phase 10; older tenants don't have it)
    try {
      const [errors] = dbQuery(
        target.dbUrl,
        `select count(*)::int as errors, coalesce(sum(occurrences), 0)::int as times,
                count(distinct staff_id)::int as people
           from public.app_errors where last_seen_at > now() - interval '1 day'`
      );
      r.appErrors = errors;
      check(
        'app errors',
        errors.errors ? 'warn' : 'ok',
        errors.errors
          ? `${errors.errors} in the last 24 h (${errors.times} times, ${errors.people} people): Settings > App errors`
          : 'none in the last 24 h'
      );
    } catch {
      check('app errors', 'unknown', 'no app_errors table yet (migrate)');
    }

    const setUp = r.db.set_up;
    r.setUp = setUp;
    const lastSale = r.db.last_sale ? new Date(r.db.last_sale).toISOString().slice(0, 10) : 'none';
    check(
      'business',
      setUp ? 'ok' : 'warn',
      `${r.db.business ? `"${r.db.business}"` : 'no business row'} · ${setUp ? 'set up' : 'first-run setup not done'} · ${r.db.active_staff} active staff · last sale ${lastSale} · ${r.db.db_size} · Postgres ${r.db.postgres}`
    );
  }

  // web: the tenant's site publishes this project's public config
  let apiUrl = target.apiUrl;
  let anonKey = target.anonKey;
  if (!target.dev) {
    if (!target.webUrl) {
      check('web', 'warn', 'no webUrl in tenants.json');
    } else {
      const manifest = await getJson(new URL('/tenant.json', target.webUrl).toString());
      if (manifest.status !== 200 || !manifest.data?.supabaseUrl) {
        check(
          'web',
          'fail',
          `${target.webUrl}/tenant.json not readable (${manifest.error ?? `HTTP ${manifest.status}`})`
        );
      } else {
        apiUrl = manifest.data.supabaseUrl;
        anonKey = manifest.data.supabaseAnonKey;
        const ref = apiUrl.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1];
        if (target.projectRef && ref !== target.projectRef) {
          check(
            'web',
            'fail',
            `${target.webUrl} points at project ${ref}, not ${target.projectRef}`
          );
          apiUrl = null; // its API is another project's: don't report it as this tenant's
        } else {
          check('web', 'ok', `${target.webUrl} → this project`);
        }
      }
    }
  }

  // API, through public endpoints with the public key
  if (apiUrl && anonKey) {
    const headers = { apikey: anonKey };
    const settings = await getJson(`${apiUrl}/auth/v1/settings`, headers);
    if (settings.status === 200) {
      const open = settings.data?.disable_signup === false;
      r.signupsOpen = open;
      if (!open) check('sign-ups', 'ok', 'public sign-ups off');
      else if (target.dev)
        check('sign-ups', 'warn', 'public sign-ups on (dev project; never on a tenant)');
      else if (r.db && !r.setUp)
        check(
          'sign-ups',
          'warn',
          'public sign-ups on: needed until the owner signs up, then turn them off'
        );
      else
        check(
          'sign-ups',
          'fail',
          'public sign-ups ON: anyone with the site can create a login (Auth > Sign In / Providers)'
        );
    } else {
      check(
        'sign-ups',
        'fail',
        `auth settings not readable (${settings.error ?? `HTTP ${settings.status}`})`
      );
    }

    const probe = await getJson(`${apiUrl}/rest/v1/business?select=name`, {
      ...headers,
      'Accept-Profile': 'shiftpos_probe',
    });
    const exposed = probe.data?.hint
      ?.match(/exposed: (.*)$/)?.[1]
      ?.split(',')
      .map((s) => s.trim());
    r.exposedSchemas = exposed ?? null;
    if (!exposed) check('API', 'warn', 'could not read which schemas the API exposes');
    else if (exposed.includes('private'))
      check('API', 'fail', `the API exposes private: ${exposed.join(', ')} (Settings > Data API)`);
    else check('API', 'ok', `exposes ${exposed.join(', ')}`);

    const anonRead = await getJson(`${apiUrl}/rest/v1/business?select=name`, headers);
    if (anonRead.status === 200)
      check('API', 'fail', 'signed-out users can read public.business (anon grants)');
    else if (anonRead.status === 401 || anonRead.status === 403)
      check('API', 'ok', "signed-out users can't read tables");
    else check('API', 'warn', `signed-out table read returned HTTP ${anonRead.status}`);
  } else if (!r.checks.some((c) => c.area === 'web' && c.level === 'fail')) {
    check('API', 'warn', 'no public URL / key to probe the API');
  }

  // project, through the Management API
  if (!target.projectRef) {
    check('project', 'warn', 'no projectRef: Edge Functions, auth and backups not checked');
  } else {
    const base = `/projects/${target.projectRef}`;
    const project = await managementGet(base);
    if (!project.ok && /not found/i.test(project.error)) {
      check(
        'project',
        'fail',
        `project ${target.projectRef} not found (wrong projectRef, or the token can't see it)`
      );
      return r;
    }
    const [fns, auth, backups] = await Promise.all([
      managementGet(`${base}/functions`),
      managementGet(`${base}/config/auth`),
      managementGet(`${base}/database/backups`),
    ]);

    if (fns.ok) {
      const deployed = new Map(fns.data.map((f) => [f.slug, f]));
      const missing = localFunctions.filter((f) => deployed.get(f)?.status !== 'ACTIVE');
      const list = localFunctions.map((f) => `${f} v${deployed.get(f)?.version ?? '–'}`).join(', ');
      check(
        'functions',
        missing.length ? 'fail' : 'ok',
        missing.length
          ? `not deployed / not active: ${missing.join(', ')} (yarn tenants:deploy-functions)`
          : list
      );
    } else check('functions', 'unknown', fns.error);

    if (auth.ok) {
      const a = auth.data;
      const hookOk =
        a.hook_custom_access_token_enabled &&
        /custom_access_token_hook/.test(a.hook_custom_access_token_uri ?? '');
      check(
        'auth hook',
        hookOk ? 'ok' : 'fail',
        hookOk
          ? 'custom access token hook on'
          : "custom access token hook OFF: roles and permissions won't reach the app (Auth > Hooks)"
      );
      check(
        'auth',
        (a.jwt_exp ?? 3600) > 3600 ? 'warn' : 'ok',
        `JWT expiry ${a.jwt_exp ?? '?'} s (role changes reach a person when it renews)`
      );
      check(
        'auth',
        a.smtp_host ? 'ok' : 'warn',
        a.smtp_host
          ? `custom SMTP (${a.smtp_host})`
          : "no custom SMTP: staff invite emails use Supabase's limited sender"
      );
    } else {
      check('auth hook', 'unknown', auth.error);
    }

    if (backups.ok) {
      const b = backups.data;
      const latest = (b.backups ?? [])
        .map((x) => x.inserted_at)
        .sort()
        .at(-1);
      check(
        'backups',
        latest || b.pitr_enabled ? 'ok' : 'warn',
        `${b.pitr_enabled ? 'PITR on' : 'PITR off'}; latest daily backup ${latest ? latest.slice(0, 16) : 'none'}`
      );
    } else check('backups', 'unknown', backups.error);
  }

  return r;
}

// ----------------------------------------------------------------------

const reports = [];
for (const target of targets) {
  if (!asJson) process.stdout.write(`checking ${target.slug}…\n`);
  reports.push(await inspect(target));
}

// Schema drift: compare each kind of object with dev, else the most common tenant fingerprint,
// among databases on the same migration version.
for (const r of reports.filter((x) => x.db)) {
  const peers = reports.filter((x) => x !== r && x.db && x.version === r.version);
  if (!peers.length) {
    const fingerprint = crypto
      .createHash('md5')
      .update(JSON.stringify(r.db.schema))
      .digest('hex')
      .slice(0, 10);
    r.checks.push({
      area: 'schema',
      level: 'ok',
      text: `fingerprint ${fingerprint} (nothing else on ${r.version} to compare with)`,
    });
    continue;
  }
  const ref = peers.find((x) => x.dev);
  const differs = Object.keys(r.db.schema).filter((kind) => {
    if (ref) return ref.db.schema[kind] !== r.db.schema[kind];
    const counts = {};
    [r, ...peers].forEach(
      (x) => (counts[x.db.schema[kind]] = (counts[x.db.schema[kind]] ?? 0) + 1)
    );
    const common = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    return r.db.schema[kind] !== common;
  });
  const against =
    ref && !r.dev
      ? 'dev'
      : `the other ${peers.length === 1 ? 'database' : 'databases'} on ${r.version}`;
  r.checks.push(
    differs.length
      ? {
          area: 'schema',
          level: r.dev ? 'warn' : 'fail',
          text: `differs from ${against} in: ${differs.join(', ')} (changed by hand?)`,
        }
      : { area: 'schema', level: 'ok', text: `same as ${against}` }
  );
}

if (asJson) {
  console.log(JSON.stringify(reports, null, 2));
} else {
  const icon = { ok: '✔', warn: '⚠', fail: '✖', unknown: '?' };
  const order = [
    'database',
    'migrations',
    'schema',
    'business',
    'app errors',
    'web',
    'sign-ups',
    'API',
    'functions',
    'auth hook',
    'auth',
    'backups',
    'project',
  ];
  for (const r of reports) {
    console.log(`\n▶ ${r.name} (${r.slug})`);
    [...r.checks]
      .sort((a, b) => order.indexOf(a.area) - order.indexOf(b.area))
      .forEach((c) => console.log(`  ${icon[c.level]} ${c.area.padEnd(10)} ${c.text}`));
  }
  console.log(`\nRepo is at ${latestLocal} (${local.length} migrations).`);
  console.log('Summary');
  for (const r of reports) {
    const fails = r.checks.filter((c) => c.level === 'fail').length;
    const warns = r.checks.filter((c) => c.level === 'warn').length;
    const unknown = r.checks.filter((c) => c.level === 'unknown').length;
    console.log(
      `  ${fails ? '✖' : warns ? '⚠' : '✔'} ${r.slug}: ${r.version ?? 'no migrations'}` +
        `${fails ? `, ${fails} failing` : ''}${warns ? `, ${warns} to look at` : ''}${unknown ? `, ${unknown} unknown (token scopes)` : ''}`
    );
  }
}

if (reports.some((r) => r.checks.some((c) => c.level === 'fail'))) {
  process.exitCode = 1;
}
