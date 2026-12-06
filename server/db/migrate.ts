import * as dotenv from 'dotenv';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { z } from 'zod';
import { createDatabase } from './client.js';

dotenv.config({ quiet: true });

const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ }).parse(process.env['DATABASE_URL'], {
  error: () => 'DATABASE_URL (postgresql://…) est requise pour migrer',
});

const db = createDatabase(databaseUrl);
try {
  await migrate(db, { migrationsFolder: 'server/db/migrations' });
  console.info('Migrations appliquées');
} finally {
  await db.$client.end();
}
