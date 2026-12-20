// Apply pending migrations in supabase/migrations to every tenant database.
//   yarn tenants:migrate              all tenants, stop at the first failure
//   yarn tenants:migrate --dry-run    show what would run
//   yarn tenants:migrate --only acme  one tenant
//   yarn tenants:migrate --continue   keep going after a failure
import { dbUrlFor, parseArgs, supabaseCli, loadTenants, forEachTenant } from './lib.mjs';

const args = parseArgs();
const tenants = loadTenants(args);

forEachTenant(
  tenants,
  (tenant) => {
    const dbUrl = dbUrlFor(tenant);
    const target = `--remote=${dbUrl}`;
    const cliArgs = ['db', 'push', target];
    // hosted changes need an explicit --yes; a dry run changes nothing
    cliArgs.push(args.flags.has('dry-run') ? '--dry-run' : '--yes');
    return supabaseCli(cliArgs, { mask: [target] });
  },
  { keepGoing: args.flags.has('continue') }
);
