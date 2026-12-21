import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

// ----------------------------------------------------------------------

/**
 * Errors of the main process (printing, the scanner, updates…): written to
 * <userData>/logs/main.log (one JSON line each; the file is rolled to main.log.1 past 1 MB) and
 * handed to the page, which reports them like its own (src/monitoring: Sentry + the tenant's
 * app_errors). Errors before the page is ready wait for it. A renderer crash is logged and
 * reported once the page is back.
 */

const MAX_LOG = 1024 * 1024;
const pending = [];
let deliver = null;

export function logFile() {
  return path.join(app.getPath('userData'), 'logs', 'main.log');
}

function writeLog(entry) {
  try {
    const file = logFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_LOG) fs.renameSync(file, `${file}.1`);
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
  } catch {
    // nowhere left to write: give up quietly
  }
}

function toEntry(error, origin) {
  const err = error instanceof Error ? error : new Error(String(error));
  return {
    at: new Date().toISOString(),
    origin,
    name: err.name,
    message: String(err.message).slice(0, 1000),
    stack: String(err.stack ?? '').slice(0, 8000),
    version: app.getVersion(),
  };
}

/** Writes an error to the main log only (expected failures: a printer offline…). */
export function logMainError(error, origin = 'main') {
  writeLog(toEntry(error, origin));
}

/** Records a main-process error and passes it to the page (now or when it's ready). */
export function reportMainError(error, origin = 'main') {
  const entry = toEntry(error, origin);
  writeLog(entry);

  console.error(`[main] ${entry.origin}: ${entry.message}`);
  const payload = { name: entry.name, message: entry.message, stack: entry.stack, origin };
  if (deliver) deliver(payload);
  else if (pending.length < 50) pending.push(payload);
}

/** The page is ready to receive errors (call on each load of the main window). */
export function attachErrorReceiver(send) {
  deliver = send;
  pending.splice(0).forEach((payload) => send(payload));
}

export function detachErrorReceiver() {
  deliver = null;
}

export function installMainErrorHandlers() {
  process.on('uncaughtException', (error) => reportMainError(error, 'uncaughtException'));
  process.on('unhandledRejection', (reason) => reportMainError(reason, 'unhandledRejection'));
  app.on('render-process-gone', (_event, _contents, details) =>
    reportMainError(
      new Error(`The app's page stopped (${details.reason}, exit code ${details.exitCode})`),
      'render-process-gone'
    )
  );
  app.on('child-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit') {
      reportMainError(
        new Error(`${details.type} process stopped (${details.reason})`),
        'child-process-gone'
      );
    }
  });
}
