import { HttpErrorResponse } from '@angular/common/http';
import * as z from 'zod';
import type { AppError } from './app-error';

export type { AppError } from './app-error';

const BetterAuthCodeSchema = z.object({ code: z.string() });
const FieldErrorsSchema = z.object({
  errors: z.array(z.object({ path: z.string(), message: z.string() })),
});

export function toAppError(err: unknown): AppError {
  if (!(err instanceof HttpErrorResponse)) return { kind: 'server' };
  switch (err.status) {
    case 0:
      return { kind: 'network' };
    case 400:
    case 422:
      return {
        kind: 'invalid',
        errors: FieldErrorsSchema.safeParse(err.error).data?.errors ?? [],
        ...codeOf(err.error),
      };
    case 401:
      return { kind: 'unauthenticated', ...codeOf(err.error) };
    case 403:
      return { kind: 'forbidden', ...codeOf(err.error) };
    case 404:
      return { kind: 'not-found', ...codeOf(err.error) };
    case 409:
      return { kind: 'conflict', ...codeOf(err.error) };
    case 429:
      return {
        kind: 'rate-limited',
        retryAfterSeconds: retryAfterSeconds(err),
        ...codeOf(err.error),
      };
    default:
      return { kind: 'server', ...codeOf(err.error) };
  }
}

function codeOf(body: unknown): { readonly code?: string } {
  const parsed = BetterAuthCodeSchema.safeParse(body);
  return parsed.success ? { code: parsed.data.code } : {};
}

function retryAfterSeconds(err: HttpErrorResponse): number | null {
  const header = err.headers.get('Retry-After');
  if (header === null || !/^\d+$/.test(header.trim())) return null;
  return Number(header.trim());
}
