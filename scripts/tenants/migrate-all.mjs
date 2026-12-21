// Apply pending migrations in supabase/migrations to every tenant database.
//   yarn tenants:migrate --dry-run    apply the pending migrations to each tenant's real data
//                                     inside a transaction that is rolled back: shows what
//                                     would run and whether it succeeds; changes nothing
//   yarn tenants:migrate              per tenant: the same dry run, then the real push;
//                                     stops at the first failure
//   yarn tenants:migrate --list       only list pending migrations (supabase db push --dry-run)
//   --only <slug>   one tenant ("dev" = the dev project from .env)
//   --dev           also the dev project, first
//   --continue      keep going after a failure
//
// A tenant whose history has a migration that isn't in this repo is skipped: someone
// changed it by hand or it's ahead of this checkout. Pull, or see RUNBOOK.md.
import {
  fail,
  parseArgs,
  devTarget,
  supabaseCli,
  tenantTargets,
  appliedVersions,
  localMigrations,
} from './lib.mjs';
import { dryRun } from './dry-run.mjs';

const args = parseArgs();
const dryOnly = args.flags.has('dry-run');
const listOnly = args.flags.has('list');
const keepGoing = args.flags.has('continue');

const dev = devTarget();
const targets = [
  ...((args.flags.has('dev') || args.only === 'dev') && dev ? [dev] : []),
  ...tenantTargets(args),
];
if (!targets.length) fail('Nothing to migrate (no tenants.json; add --dev for the dev project).');

const local = localMigrations();
const localVersions = new Set(local.map((m) => m.version));
const results = [];

for (const target of targets) {
  console.log(`\n▶ ${target.name} (${target.slug})`);
  const result = { target, ok: false, note: '' };
  results.push(result);

  try {
    if (!target.dbUrl) throw new Error(target.dbError ?? 'no database URL');

    if (listOnly) {
      result.ok = supabaseCli(['db', 'push', `--remote=${target.dbUrl}`, '--dry-run'], {
        mask: [`--remote=${target.dbUrl}`],
      });
      if (!result.ok) result.note = 'supabase db push --dry-run failed';
    } else {
      const applied = appliedVersions(target.dbUrl);
      const unknown = applied.filter((v) => !localVersions.has(v));
      if (unknown.length) {
        throw new Error(`its history has migrations this repo doesn't: ${unknown.join(', ')}`);
      }
      const appliedSet = new Set(applied);
      const pending = local.filter((m) => !appliedSet.has(m.version));

      if (!pending.length) {
        console.log(`  up to date (${applied.at(-1) ?? 'no migrations'})`);
        result.ok = true;
        result.note = 'up to date';
      } else {
        console.log(`  pending (${pending.length}):`);
        pending.forEach((m) => console.log(`    ${m.version}_${m.name}`));

        const t0 = Date.now();
        const dry = dryRun(target.dbUrl, pending);
        const secs = ((Date.now() - t0) / 1000).toFixed(1);
        if (!dry.ok) {
          throw new Error(
            `dry run failed${dry.migration ? ` in ${dry.migration}` : ''}: ${dry.message}`
          );
        }
        console.log(
          `  ✔ dry run: all ${pending.length} apply cleanly on this data (rolled back, ${secs}s)`
        );

        if (dryOnly) {
          result.ok = true;
          result.note = `${pending.length} pending, dry run ok`;
        } else {
          const mask = [`--remote=${target.dbUrl}`];
          if (!supabaseCli(['db', 'push', `--remote=${target.dbUrl}`, '--yes'], { mask })) {
            throw new Error(
              'supabase db push failed (see above): run yarn tenants:status --only <slug> and see RUNBOOK.md'
            );
          }
          const now = appliedVersions(target.dbUrl);
          const missing = pending.filter((m) => !now.includes(m.version));
          if (missing.length)
            throw new Error(
              `still pending after push: ${missing.map((m) => m.version).join(', ')}`
            );
          result.ok = true;
          result.note = `applied ${pending.length}, now at ${now.at(-1)}`;
        }
      }
    }
  } catch (error) {
    result.note = error.message;
    console.error(`  ✖ ${error.message}`);
  }

  if (!result.ok && !keepGoing) break;
}

console.log(`\nSummary${dryOnly ? ' (dry run, nothing changed)' : ''}`);
for (const { target, ok, note } of results) {
  console.log(`  ${ok ? '✔' : '✖'} ${target.slug}${note ? `: ${note}` : ''}`);
}
for (const target of targets.slice(results.length))
  console.log(`  – ${target.slug} (skipped after a failure)`);

if (results.some((r) => !r.ok)) process.exit(1);
