// Deploy every Edge Function in supabase/functions to every tenant project.
//   yarn tenants:deploy-functions [--only acme] [--continue]
// Needs SUPABASE_ACCESS_TOKEN (in .env.tenants or the environment).
import fs from 'node:fs';
import path from 'node:path';

import { ROOT, fail, secrets, parseArgs, supabaseCli, loadTenants, forEachTenant } from './lib.mjs';

const args = parseArgs();
const functionsDir = path.join(ROOT, 'supabase/functions');
const functions = fs.existsSync(functionsDir)
  ? fs
      .readdirSync(functionsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
      .map((d) => d.name)
  : [];

if (!functions.length) {
  console.log('No Edge Functions to deploy yet.');
  process.exit(0);
}
if (!secrets.SUPABASE_ACCESS_TOKEN) fail('SUPABASE_ACCESS_TOKEN is not set');

forEachTenant(
  loadTenants(args),
  (tenant) =>
    supabaseCli(['functions', 'deploy', `--remote=${tenant.projectRef}`, '--use-api', '--yes'], {
      env: { SUPABASE_ACCESS_TOKEN: secrets.SUPABASE_ACCESS_TOKEN },
    }),
  { keepGoing: args.flags.has('continue') }
);
