import { neon } from '@neondatabase/serverless';
import * as dotenv from 'dotenv';
import { drizzle } from 'drizzle-orm/neon-http';
import { migrate } from 'drizzle-orm/neon-http/migrator';
import { z } from 'zod';

dotenv.config({ quiet: true });

const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ }).parse(process.env['DATABASE_URL'], {
  error: () => 'DATABASE_URL (postgresql://…) est requise pour migrer',
});

await migrate(drizzle({ client: neon(databaseUrl) }), {
  migrationsFolder: 'server/db/migrations',
});
console.info('Migrations appliquées');
