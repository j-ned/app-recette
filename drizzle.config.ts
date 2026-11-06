import { defineConfig } from 'drizzle-kit';

// `generate` n'a pas besoin de base ; `migrate` lit DATABASE_URL (jamais la prod en local).
export default defineConfig({
  dialect: 'postgresql',
  schema: './server/db/schema.ts',
  out: './server/db/migrations',
  dbCredentials: { url: process.env['DATABASE_URL'] ?? '' },
  strict: true,
  verbose: true,
});
