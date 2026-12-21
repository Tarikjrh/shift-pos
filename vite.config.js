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

/**
 * `--mode electron` builds the desktop app (yarn electron:build / electron:dev): no tenant is
 * baked in (each till is connected on first launch, see src/tenant) and no tenant.json.
 */
const BLANK_TENANT = {
  'import.meta.env.VITE_TENANT_NAME': '""',
  'import.meta.env.VITE_SUPABASE_URL': '""',
  'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const electron = mode === 'electron';

  return {
    define: electron ? BLANK_TENANT : {},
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
    preview: { port: PORT, host: true },
  };
});
