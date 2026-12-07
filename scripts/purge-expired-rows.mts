import { createDatabase } from '../server/db/client.js';
import { purgeExpiredRows } from '../server/db/expired-rows-purge.js';
import { systemClock } from '../server/rate-limit.js';
import { redactedFor, requiredDatabaseUrl } from './database-url.mjs';

const databaseUrl = requiredDatabaseUrl('purger les sessions, liens et invitations expirés');
const redacted = redactedFor(databaseUrl);
const db = createDatabase(databaseUrl);

try {
  const report = await purgeExpiredRows(db, new Date(systemClock.now()));
  // Des comptes seulement : ni jeton, ni identifiant de compte.
  console.info(JSON.stringify({ purged: report }));
} catch (error) {
  console.error(redacted(error));
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
