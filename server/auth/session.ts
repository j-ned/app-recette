import type { MiddlewareHandler } from 'hono';
import { problem } from '../problem.js';
import type { AuthService, Viewer } from './auth-service.js';

interface ViewerEnv {
  readonly Variables: { readonly viewer: Viewer };
}

interface SignedInEnv {
  readonly Variables: { readonly viewer: Extract<Viewer, { kind: 'user' }> };
}

export function loadViewer(auth: AuthService): MiddlewareHandler<ViewerEnv> {
  return async (c, next) => {
    c.set('viewer', await auth.getViewer(c.req.raw.headers));
    await next();
  };
}

export function requireUser(auth: AuthService): MiddlewareHandler<SignedInEnv> {
  return async (c, next) => {
    const viewer = await auth.getViewer(c.req.raw.headers);
    if (viewer.kind === 'anonymous') {
      return problem(c, { title: 'Authentification requise', status: 401 });
    }
    c.set('viewer', viewer);
    await next();
    return undefined;
  };
}
