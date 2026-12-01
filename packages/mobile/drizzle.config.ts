import { defineConfig } from 'drizzle-kit';

// Generates SQL migrations for the on-device database. Run `pnpm db:local:generate` after changing
// src/data/db/schema.ts; it also rebuilds src/data/db/migrations.generated.ts.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/data/db/schema.ts',
  out: './src/data/db/migrations',
});
