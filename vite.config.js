import fs from 'fs';
import path from 'path';
import checker from 'vite-plugin-checker';
import { loadEnv, defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';

// ----------------------------------------------------------------------

const PORT = 3030;

/**
 * Publishes /tenant.json with this deployment's public tenant config
 * (name, Supabase URL, anon key). The Electron app reads it during till setup.
 * Only public values: the anon key already ships inside the JS bundle.
 */
function tenantManifest(env) {
  const manifest = () =>
    JSON.stringify(
      {
        name: env.VITE_TENANT_NAME ?? '',
        supabaseUrl: env.VITE_SUPABASE_URL ?? '',
        supabaseAnonKey: env.VITE_SUPABASE_ANON_KEY ?? '',
      },
      null,
      2
    );

  return {
    name: 'shiftpos-tenant-manifest',
    configureServer(server) {
      server.middlewares.use('/tenant.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(manifest());
      });
    },
    generateBundle() {
      if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
        this.warn('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY not set: tenant.json not emitted');
        return;
      }
      this.emitFile({ type: 'asset', fileName: 'tenant.json', source: manifest() });
    },
  };
}

/** The headers vercel.json sends on every path (security headers, CSP). */
function vercelHeaders() {
  const config = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8'));
  const all = config.headers?.find((h) => h.source === '/(.*)')?.headers ?? [];
  return Object.fromEntries(all.map((h) => [h.key, h.value]));
}

/**
 * `--mode electron` builds the desktop app (yarn electron:build / electron:dev): no tenant is
 * baked in (each till is connected on first launch, see src/tenant) and no tenant.json.
 */
const BLANK_TENANT = {
  'import.meta.env.VITE_TENANT_NAME': '""',
  'import.meta.env.VITE_SUPABASE_URL': '""',
  'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
};

const APP_VERSION = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')
).version;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const electron = mode === 'electron';

  return {
    // the app's version, for error reports (src/monitoring)
    define: {
      'import.meta.env.VITE_APP_VERSION': JSON.stringify(APP_VERSION),
      ...(electron ? BLANK_TENANT : {}),
    },
    build: electron ? { outDir: 'dist-electron/app', emptyOutDir: true } : {},
    plugins: [
      react(),
      !electron && tenantManifest(env),
      checker({
        eslint: {
          useFlatConfig: true,
          lintCommand: 'eslint "./src/**/*.{js,jsx,ts,tsx}"',
          dev: { logLevel: ['error'] },
        },
        overlay: {
          position: 'tl',
          initialIsOpen: false,
        },
      }),
    ],
    resolve: {
      alias: [
        {
          find: /^src(.+)/,
          replacement: path.resolve(process.cwd(), 'src/$1'),
        },
      ],
    },
    server: { port: PORT, host: true },
    // `yarn start` (vite preview) serves the build with the same headers as Vercel, CSP included
    preview: { port: PORT, host: true, headers: vercelHeaders() },
  };
});
