/** @type {import('jest').Config} */
const preset = require('jest-expo/jest-preset');

module.exports = {
  preset: 'jest-expo',
  // fractional-indexing ships ESM only; transform it like the other packages the preset lets through.
  transformIgnorePatterns: preset.transformIgnorePatterns.map((p) =>
    p.replace('(?!(.pnpm|', '(?!(.pnpm|fractional-indexing|@shopify/flash-list|'),
  ),
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // lucide's "react-native" export condition points at ESM that Jest cannot load; use its CJS build.
    // Only per-icon paths are mapped on purpose: the barrel must never be imported (see design/icons/lucide.ts).
    '^lucide-react-native/icons/(.*)$':
      '<rootDir>/node_modules/lucide-react-native/dist/cjs/icons/$1.js',
  },
  // `*.real.test.ts` need Node's own fetch and a running Supabase: Vitest runs them (vitest.real.config.ts).
  testPathIgnorePatterns: ['/node_modules/', '/e2e/', '\\.real\\.test\\.ts$'],
};
