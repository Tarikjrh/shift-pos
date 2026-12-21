// ----------------------------------------------------------------------

/**
 * yarn electron:dev — the desktop app against a Vite dev server (hot reload for the React app).
 * The dev server runs in `electron` mode (no tenant from .env), so the device setup screen
 * shows on first launch: connect it to `localhost:3030` while `yarn dev` runs, which serves
 * your dev tenant's /tenant.json. Restart this script after changing files in electron/.
 *
 * Extra environment:
 *   SHIFTPOS_PRINT_TO_DIR=/tmp/receipts   write print jobs to files instead of printers
 *   SHIFTPOS_ELECTRON_PORT=3040           dev server port
 *   SHIFTPOS_USER_DATA=/tmp/profile       a separate app profile (try the first launch again)
 * Arguments after `yarn electron:dev` go to Electron (e.g. --remote-debugging-port=9222).
 */

import { spawn } from 'node:child_process';

import { createServer } from 'vite';
import electronPath from 'electron';

const port = Number(process.env.SHIFTPOS_ELECTRON_PORT || 3040);

const server = await createServer({
  mode: 'electron',
  server: { port, strictPort: true, host: '127.0.0.1' },
});
await server.listen();

const url = `http://127.0.0.1:${port}/`;
console.log(`[electron:dev] renderer at ${url}`);

const child = spawn(electronPath, ['.', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url },
});

const stop = async (code = 0) => {
  await server.close();
  process.exit(code);
};

child.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => child.kill('SIGINT'));
process.on('SIGTERM', () => child.kill('SIGTERM'));
