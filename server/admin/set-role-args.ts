import { parseArgs } from 'node:util';
import { z } from 'zod';
import { UserRoleSchema, type UserRole } from '../../src/app/core/models/user-role.model.js';

type SetRoleArgs =
  | { readonly kind: 'valid'; readonly email: string; readonly role: UserRole }
  | { readonly kind: 'refused'; readonly reason: string };

const normalizedEmail = z.string().trim().toLowerCase().pipe(z.email());

const SetRoleArgsSchema = z
  .object({ email: normalizedEmail, role: UserRoleSchema, confirm: normalizedEmail })
  .refine(({ email, confirm }) => email === confirm, {
    message: 'doit reprendre exactement l’email de --email',
    path: ['confirm'],
  });

const USAGE = 'usage : pnpm db:set-role --email <email> --role user|admin --confirm <email>';

type ParsedOptions =
  { readonly ok: true; readonly values: unknown } | { readonly ok: false; readonly reason: string };

function readOptions(argv: readonly string[]): ParsedOptions {
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: {
        email: { type: 'string' },
        role: { type: 'string' },
        confirm: { type: 'string' },
      },
      strict: true,
      allowPositionals: false,
    });
    return { ok: true, values };
  } catch (error) {
    // `parseArgs` lève sur une option inconnue : c'est un refus d'arguments, pas une panne.
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

/** Ressaisir l'email désigne le compte deux fois : une faute de frappe ne promeut personne. */
export function parseSetRoleArgs(argv: readonly string[]): SetRoleArgs {
  const options = readOptions(argv);
  if (!options.ok) return { kind: 'refused', reason: `${options.reason}\n${USAGE}` };
  const parsed = SetRoleArgsSchema.safeParse(options.values);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      ({ path, message }) => `--${path.join('.')} : ${message}`,
    );
    return { kind: 'refused', reason: `${issues.join('\n')}\n${USAGE}` };
  }
  return { kind: 'valid', email: parsed.data.email, role: parsed.data.role };
}
