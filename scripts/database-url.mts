import { z } from 'zod';

// Pas de dotenv : un `.env` local pointant une base partagée ne doit jamais être purgé par mégarde.
export function requiredDatabaseUrl(purpose: string): string {
  return z.url({ protocol: /^postgres(ql)?$/ }).parse(process.env['DATABASE_URL'], {
    error: () => `DATABASE_URL (postgresql://…) est requise pour ${purpose}`,
  });
}

/** Un message d'erreur du driver ne doit jamais faire fuir l'URL ni le mot de passe dans les logs. */
export function redactedFor(databaseUrl: string): (error: unknown) => string {
  const password = decodeURIComponent(new URL(databaseUrl).password);
  const describe = (value: unknown): string =>
    value instanceof Error ? `${value.name}: ${value.message}` : String(value);
  return (error) => {
    // Drizzle enveloppe l'erreur du driver : la cause porte le diagnostic utile.
    const message =
      error instanceof Error && error.cause !== undefined
        ? `${describe(error)}\ncause : ${describe(error.cause)}`
        : describe(error);
    const withoutUrl = message.replaceAll(databaseUrl, '[DATABASE_URL]');
    return password ? withoutUrl.replaceAll(password, '[secret]') : withoutUrl;
  };
}
