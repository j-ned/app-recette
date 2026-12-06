import { createDatabase } from '../server/db/client.js';
import { createDrizzleRateLimiter } from '../server/db/drizzle-rate-limiter.js';
import { systemClock } from '../server/rate-limit.js';
import { runRateLimitRetention } from '../server/rate-limit-retention.js';
import { redactedFor, requiredDatabaseUrl } from './database-url.mjs';

const databaseUrl = requiredDatabaseUrl('purger les compteurs de débit');
const redacted = redactedFor(databaseUrl);
const db = createDatabase(databaseUrl);

try {
  const report = await runRateLimitRetention({
    limiter: createDrizzleRateLimiter(db),
    clock: systemClock,
  });
  // Des comptes seulement : ni clé, ni adresse IP, ni empreinte d'email.
  console.info(JSON.stringify({ purged: report }));
} catch (error) {
  console.error(redacted(error));
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
