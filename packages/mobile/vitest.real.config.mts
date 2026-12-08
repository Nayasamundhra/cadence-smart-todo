import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * The real-server suites (`*.real.test.ts`): plain Node, no React Native, so they can use Node's own
 * fetch against a local Supabase. Jest ignores these files. Run with `pnpm test:sync-real`.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': src('./src'),
      // drizzle's expo driver imports the native module at load time; the tests use node:sqlite instead.
      'expo-sqlite': src('./src/test/stubs/expo-sqlite.ts'),
    },
  },
  test: {
    globals: true,
    include: ['src/**/*.real.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Let Vite (and so the alias above) process drizzle instead of Node loading it directly.
    server: { deps: { inline: [/drizzle-orm/] } },
  },
});
