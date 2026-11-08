import { zValidator } from '@hono/zod-validator';
import type { Context } from 'hono';
import { z } from 'zod';
import { problem } from './problem.js';

export const IdParamSchema = z.object({ id: z.string().min(1).max(128) });

type ZodIssues = readonly z.core.$ZodIssue[];

function invalidRequest(c: Context, issues: ZodIssues): Response {
  return problem(c, {
    title: 'Requête invalide',
    status: 400,
    errors: issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
  });
}

/** zValidator avec réponse 400 au format problem+json. */
export function validate<T extends z.ZodType>(target: 'json' | 'param' | 'query', schema: T) {
  return zValidator(target, schema, (result, c) => {
    if (!result.success) return invalidRequest(c, result.error.issues);
    return undefined;
  });
}
