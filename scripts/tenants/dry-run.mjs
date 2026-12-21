// A real dry run of pending migrations on one database: every pending migration runs, in
// order, against the live schema and data inside one DO block that ends by raising, so
// Postgres rolls everything back. Nothing is recorded in the migration history.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

import { dbExecFile } from './lib.mjs';

const OK = 'shiftpos-dry-run-ok';
const FAILED = 'shiftpos-dry-run-failed';

function dollarQuote(text, label) {
  for (;;) {
    const tag = `$${label}_${crypto.randomBytes(6).toString('hex')}$`;
    if (!text.includes(tag)) return `${tag}${text}${tag}`;
  }
}

/** The single SQL statement that applies `migrations` ({ version, name, file }) and rolls back. */
export function dryRunSql(migrations) {
  const steps = migrations.map((m) => {
    const sql = fs.readFileSync(m.file, 'utf8');
    const label = `${m.version}_${m.name}`.replace(/'/g, "''");
    return [
      '  begin',
      `    execute ${dollarQuote(sql, 'shiftpos_m')};`,
      '  exception when others then',
      `    raise exception '${FAILED}|${label}|%', sqlerrm;`,
      '  end;',
    ].join('\n');
  });
  return dollarQuote(
    ['begin', ...steps, `  raise exception '${OK}';`, 'end'].join('\n'),
    'shiftpos_dry_run'
  ).replace(/^/, 'do ');
}

/**
 * Applies `migrations` to the database and rolls back.
 * Returns { ok: true } or { ok: false, migration, message }.
 */
export function dryRun(dbUrl, migrations) {
  if (!migrations.length) return { ok: true };

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiftpos-dry-run-'));
  const file = path.join(dir, 'dry-run.sql');
  try {
    fs.writeFileSync(file, `${dryRunSql(migrations)};\n`, { mode: 0o600 });
    const { message } = dbExecFile(dbUrl, file);
    if (message.includes(OK)) return { ok: true };

    const failed = message.match(new RegExp(`${FAILED}\\|([^|]+)\\|(.*)$`, 's'));
    if (failed) return { ok: false, migration: failed[1], message: failed[2].trim() };
    return { ok: false, migration: null, message: message || 'the dry run did not finish' };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
