import { createDatabase } from '../server/db/client.js';
import { createDrizzleMessageStore } from '../server/db/drizzle-message-store.js';
import { runRetention } from '../server/messages/retention.js';
import { systemClock } from '../server/rate-limit.js';
import { redactedFor, requiredDatabaseUrl } from './database-url.mjs';

const databaseUrl = requiredDatabaseUrl('purger les messages expirés');
const redacted = redactedFor(databaseUrl);
const db = createDatabase(databaseUrl);

try {
  const report = await runRetention({
    store: createDrizzleMessageStore(db),
    clock: systemClock,
  });
  // Des comptes seulement : ni identifiant, ni contenu de message.
  console.info(JSON.stringify({ purged: report }));
} catch (error) {
  console.error(redacted(error));
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
