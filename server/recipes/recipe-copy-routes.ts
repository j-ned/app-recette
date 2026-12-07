import { Hono, type Context, type MiddlewareHandler } from 'hono';
import type { CreateRecipeInput } from '../../src/app/core/models/recipe.model.js';
import { RecipeCopyRequestSchema } from '../../src/app/core/models/recipe-visibility.model.js';
import type { AuthService, Viewer } from '../auth/auth-service.js';
import { requireUser } from '../auth/session.js';
import { type GroupId, GroupIdSchema } from '../groups/group-store.js';
import type { PhotoLibrary } from '../images/photo-library.js';
import { withPhotoReleasedOnFailure } from '../images/photo-usage.js';
import { readScopeOf } from '../moderation/read-scope.js';
import { problem } from '../problem.js';
import type { RecipeStore, StoredRecipe } from '../store.js';
import { IdParamSchema, validate } from '../validate.js';
import { groupUnavailable } from './group-unavailable.js';
import { recipeQuotaReached, recipeQuotaRefused } from './recipe-quota.js';
import { copyDecision } from './recipe-copy.js';
import { recipeView, type VoteCounter } from './recipe-view.js';
import { authorOnly, recipeNotFound } from './write-as-author.js';

interface RecipeCopyRoutesDeps {
  readonly auth: AuthService;
  readonly store: RecipeStore;
  readonly votes: VoteCounter;
  /** Absent : R2 n'est pas configuré, l'adresse de la photo est reprise telle quelle. */
  readonly photos?: PhotoLibrary | undefined;
  readonly visibilityLimit: MiddlewareHandler;
}

const notPublic = (c: Context) =>
  problem(c, {
    title: 'Seule une recette publique peut être copiée dans un groupe',
    status: 409,
    code: 'RECIPE_NOT_PUBLIC',
  });

const hidden = (c: Context) =>
  problem(c, {
    title: 'Une recette masquée ne peut pas être copiée',
    status: 409,
    code: 'RECIPE_HIDDEN',
  });

const photoUnavailable = (c: Context) =>
  problem(c, {
    title: 'Photo de la recette introuvable',
    status: 422,
    code: 'PHOTO_UNAVAILABLE',
  });

/** La copie est une nouvelle recette du groupe ; l'originale reste publique et inchangée. */
export function recipeCopyRoutes({
  auth,
  store,
  votes,
  photos,
  visibilityLimit,
}: RecipeCopyRoutesDeps) {
  const createdIn = async (
    c: Context,
    viewer: Extract<Viewer, { kind: 'user' }>,
    groupId: GroupId,
    content: CreateRecipeInput,
  ): Promise<Response> => {
    const record = (copied: CreateRecipeInput) => store.createInGroup(copied, viewer.id, groupId);
    const created = async (recipe: StoredRecipe | null) =>
      recipe ? c.json(await recipeView(recipe, viewer, votes), 201) : groupUnavailable(c);
    if (!photos) return created(await record(content));
    const photo = await photos.duplicate(viewer.id, 'recipe', content.imageUrl);
    switch (photo.kind) {
      case 'unavailable':
        return photoUnavailable(c);
      case 'kept':
        return created(await record(content));
      case 'attached':
        return created(
          await withPhotoReleasedOnFailure(photos, photo, () =>
            record({ ...content, imageUrl: photo.publicUrl }),
          ),
        );
    }
  };

  return new Hono().post(
    '/recipes/:id/copies',
    visibilityLimit,
    requireUser(auth),
    validate('param', IdParamSchema),
    validate('json', RecipeCopyRequestSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      const groupId = GroupIdSchema.parse(c.req.valid('json').groupId);
      const { viewer } = c.var;
      const decision = copyDecision(await store.getById(id, readScopeOf(viewer)), viewer);
      switch (decision.kind) {
        case 'not-found':
          return recipeNotFound(c);
        case 'forbidden':
          return authorOnly(c);
        case 'not-public':
          return notPublic(c);
        case 'hidden':
          return hidden(c);
        case 'copyable':
          if (await recipeQuotaReached(store, viewer.id)) return recipeQuotaRefused(c);
          return createdIn(c, viewer, groupId, decision.content);
      }
    },
  );
}
