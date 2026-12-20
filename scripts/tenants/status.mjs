// Show which migrations each tenant database has applied.
//   yarn tenants:status [--only acme]
import { dbUrlFor, parseArgs, supabaseCli, loadTenants, forEachTenant } from './lib.mjs';

const args = parseArgs();

forEachTenant(
  loadTenants(args),
  (tenant) => {
    const dbUrl = dbUrlFor(tenant);
    const target = `--remote=${dbUrl}`;
    return supabaseCli(['migration', 'list', target], { mask: [target] });
  },
  { keepGoing: true }
);
