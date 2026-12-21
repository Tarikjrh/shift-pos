import path from 'path';
import { defineConfig } from 'vitest/config';

// Unit tests (pure logic: money, permissions…). Kept separate from vite.config.js
// so tests don't run the eslint checker or the tenant manifest plugin.
export default defineConfig({
  resolve: {
    alias: [{ find: /^src(.+)/, replacement: path.resolve(process.cwd(), 'src/$1') }],
  },
  test: {
    include: ['src/**/*.test.js', 'electron/**/*.test.js'],
    environment: 'node',
  },
});
