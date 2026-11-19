import { DrizzleQueryError } from 'drizzle-orm';

function driverCause(cause: Error): Readonly<{ name: string; code?: string; message: string }> {
  const code = 'code' in cause && typeof cause.code === 'string' ? cause.code : undefined;
  return { name: cause.name, ...(code === undefined ? {} : { code }), message: cause.message };
}

function nestedErrors(error: Error): readonly unknown[] {
  const errors: readonly unknown[] = error instanceof AggregateError ? error.errors : [];
  return error.cause === undefined ? errors : [...errors, error.cause];
}

function carriesQueryError(error: unknown): boolean {
  if (error instanceof DrizzleQueryError) return true;
  return error instanceof Error && nestedErrors(error).some(carriesQueryError);
}

// Le message et la stack d'un DrizzleQueryError recopient ses params, et la cause du pilote peut
// citer la ligne fautive dans `detail` : il n'est journalisé que par des champs choisis, y compris
// imbriqué dans une autre erreur ; toute autre erreur reste journalisée telle quelle.
export function loggable(error: unknown): unknown {
  if (error instanceof DrizzleQueryError) {
    return {
      name: 'DrizzleQueryError',
      query: error.query,
      ...(error.cause === undefined ? {} : { cause: driverCause(error.cause) }),
    };
  }
  if (!(error instanceof Error) || !carriesQueryError(error)) return error;
  return {
    name: error.name,
    message: error.message,
    ...(error instanceof AggregateError
      ? { errors: (error.errors as readonly unknown[]).map(loggable) }
      : {}),
    ...(error.cause === undefined ? {} : { cause: loggable(error.cause) }),
  };
}
