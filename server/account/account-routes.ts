import { Hono, type MiddlewareHandler } from 'hono';
import { SetPasswordSchema, type MyRecipes } from '../../src/app/core/models/account.model.js';
import { SetAvatarSchema } from '../../src/app/core/models/upload.model.js';
import type { AuthService } from '../auth/auth-service.js';
import { requireUser } from '../auth/session.js';
import { jsonBodyMatching } from '../json-body.js';
import type { PhotoLibrary } from '../images/photo-library.js';
import {
  photoRefused,
  photosUnavailable,
  withPhotoReleasedOnFailure,
} from '../images/photo-usage.js';
import { UploadIdSchema } from '../images/upload-store.js';
import { problem } from '../problem.js';
import type { SecurityAudit } from '../security-log.js';
import { recipeViews, type VoteCounter } from '../recipes/recipe-view.js';
import type { RecipeStore } from '../store.js';
import { IdParamSchema, validate } from '../validate.js';

const MY_RECIPES_LIMIT = 100;

interface AccountDeps {
  readonly auth: AuthService;
  readonly store: RecipeStore;
  readonly votes: VoteCounter;
  readonly authLimit: MiddlewareHandler;
  readonly writeLimit: MiddlewareHandler;
  readonly audit: SecurityAudit['audit'];
  /** Absent : R2 n'est pas configuré, seule une photo non hébergée peut être retirée. */
  readonly photos?: PhotoLibrary | undefined;
}

export function accountRoutes({
  auth,
  store,
  votes,
  authLimit,
  writeLimit,
  audit,
  photos,
}: AccountDeps) {
  return new Hono()
    .get('/sessions', requireUser(auth), async (c) =>
      c.json(await auth.listSessions(c.req.raw.headers)),
    )
    .delete(
      '/sessions/:id',
      audit('session-revoke'),
      writeLimit,
      requireUser(auth),
      validate('param', IdParamSchema),
      async (c) => {
        const outcome = await auth.revokeSession(c.req.raw.headers, c.req.valid('param').id);
        switch (outcome) {
          case 'revoked':
            return c.body(null, 204);
          case 'not-found':
            return problem(c, { title: 'Ressource introuvable', status: 404 });
          case 'current':
            return problem(c, {
              title: 'Session en cours',
              status: 409,
              code: 'CURRENT_SESSION',
            });
        }
      },
    )
    .get('/recipes', requireUser(auth), async (c) => {
      const { viewer } = c.var;
      const owned = await store.listOwnedBy(viewer.id, MY_RECIPES_LIMIT + 1);
      return c.json({
        recipes: await recipeViews(owned.slice(0, MY_RECIPES_LIMIT), viewer, votes),
        hasMore: owned.length > MY_RECIPES_LIMIT,
      } satisfies MyRecipes);
    })
    .put('/avatar', writeLimit, requireUser(auth), jsonBodyMatching(SetAvatarSchema), async (c) => {
      if (!photos) return photosUnavailable(c);
      const { id: ownerId } = c.var.viewer;
      const uploadId = UploadIdSchema.parse(c.var.jsonBody.uploadId);
      const photo = await photos.attach(ownerId, 'avatar', uploadId);
      if (photo.kind === 'rejected') return photoRefused(c, photo.reason);
      const { previous } = await withPhotoReleasedOnFailure(photos, photo, () =>
        auth.setImage(c.req.raw.headers, photo.publicUrl),
      );
      if (previous !== null) await photos.discard(ownerId, 'avatar', previous);
      return c.body(null, 204);
    })
    .delete('/avatar', writeLimit, requireUser(auth), async (c) => {
      const { previous } = await auth.setImage(c.req.raw.headers, null);
      if (previous !== null) await photos?.discard(c.var.viewer.id, 'avatar', previous);
      return c.body(null, 204);
    })
    .post(
      '/password',
      audit('password-set'),
      authLimit,
      requireUser(auth),
      jsonBodyMatching(SetPasswordSchema),
      async (c) => {
        const outcome = await auth.setPassword(c.req.raw.headers, c.var.jsonBody.newPassword);
        switch (outcome) {
          case 'set':
            return c.body(null, 204);
          case 'already-set':
            return problem(c, {
              title: 'Mot de passe déjà défini',
              status: 400,
              code: 'PASSWORD_ALREADY_SET',
            });
          case 'reauth-required':
            return problem(c, {
              title: 'Reconnexion requise',
              status: 403,
              code: 'REAUTH_REQUIRED',
            });
        }
      },
    );
}
