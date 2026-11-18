import { z } from 'zod';
import { createDatabase } from '../server/db/client.js';
import { createDrizzleMessageStore } from '../server/db/drizzle-message-store.js';
import { runRetention } from '../server/messages/retention.js';
import { systemClock } from '../server/rate-limit.js';

// Pas de dotenv : un `.env` local pointant une base partagée ne doit jamais être purgé par mégarde.
const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ }).parse(process.env['DATABASE_URL'], {
  error: () => 'DATABASE_URL (postgresql://…) est requise pour purger les messages expirés',
});
const password = decodeURIComponent(new URL(databaseUrl).password);

/** Un message d'erreur du driver ne doit jamais faire fuir l'URL ni le mot de passe dans les logs. */
const redacted = (error: unknown): string => {
  const describe = (value: unknown): string =>
    value instanceof Error ? `${value.name}: ${value.message}` : String(value);
  // Drizzle enveloppe l'erreur du driver : la cause porte le diagnostic utile.
  const message =
    error instanceof Error && error.cause !== undefined
      ? `${describe(error)}\ncause : ${describe(error.cause)}`
      : describe(error);
  const withoutUrl = message.replaceAll(databaseUrl, '[DATABASE_URL]');
  return password ? withoutUrl.replaceAll(password, '[secret]') : withoutUrl;
};

try {
  const report = await runRetention({
    store: createDrizzleMessageStore(createDatabase(databaseUrl)),
    clock: systemClock,
  });
  // Des comptes seulement : ni identifiant, ni contenu de message.
  console.info(JSON.stringify({ purged: report }));
} catch (error) {
  console.error(redacted(error));
  process.exitCode = 1;
}
