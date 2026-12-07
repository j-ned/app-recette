import type { MiddlewareHandler } from 'hono';
import { problem } from '../problem.js';
import { actsAsAdmin, type AdminViewer, type AuthService, type Viewer } from './auth-service.js';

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

interface AdminEnv {
  readonly Variables: { readonly admin: AdminViewer };
}

/** Le rôle est relu en base à chaque requête : une rétrogradation vaut dès la suivante. */
export function requireAdmin(auth: AuthService): MiddlewareHandler<AdminEnv> {
  return async (c, next) => {
    const viewer = await auth.getViewer(c.req.raw.headers);
    if (viewer.kind === 'anonymous') {
      return problem(c, { title: 'Authentification requise', status: 401 });
    }
    if (!actsAsAdmin(viewer)) {
      return viewer.role === 'admin'
        ? problem(c, {
            title: 'Double authentification requise pour administrer',
            status: 403,
            code: 'ADMIN_TWO_FACTOR_REQUIRED',
          })
        : problem(c, { title: 'Action réservée à l’administration', status: 403 });
    }
    c.set('admin', viewer);
    await next();
    return undefined;
  };
}
