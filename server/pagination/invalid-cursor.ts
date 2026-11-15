import type { Context } from 'hono';
import { problem } from '../problem.js';

export const invalidCursor = (c: Context) =>
  problem(c, {
    title: 'Requête invalide',
    status: 400,
    errors: [{ path: 'cursor', message: 'Curseur de page invalide.' }],
  });
