import type { MiddlewareHandler } from 'hono';
import { problem } from '../problem';
import type { AuthService } from './auth-service';

export function requireUser(auth: AuthService): MiddlewareHandler {
  return async (c, next) => {
    const viewer = await auth.getViewer(c.req.raw.headers);
    if (viewer.kind === 'anonymous') {
      return problem(c, { title: 'Authentification requise', status: 401 });
    }
    await next();
    return undefined;
  };
}
