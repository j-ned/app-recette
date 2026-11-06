import { zValidator } from '@hono/zod-validator';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { logger } from 'hono/logger';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import {
  CreateRecipeSchema,
  RecipeCategorySchema,
  UpdateRecipeSchema,
  type CreateRecipeInput,
  type Recipe,
} from '../src/app/core/models/recipe.model';
import type { RecipeStore } from './store';
import { ImportFailure } from './importer';
import { problem } from './problem';

export interface AppDeps {
  readonly store: RecipeStore;
  readonly importRecipe: (url: string) => Promise<CreateRecipeInput>;
  readonly allowedOrigins: readonly string[];
}

/** Une recette complète tient largement sous 64 Ko ; au-delà, c'est un abus. */
const MAX_BODY_BYTES = 64 * 1024;

const ImportUrlSchema = z.object({
  url: z.url({ protocol: /^https?$/, message: 'URL http(s) attendue' }),
});

const ListQuerySchema = z.object({
  q: z.string().trim().toLowerCase().max(100).optional(),
  category: RecipeCategorySchema.optional(),
});

type ListQuery = z.infer<typeof ListQuerySchema>;

function matchesQuery(recipe: Recipe, { q, category }: ListQuery): boolean {
  if (category && recipe.category !== category) return false;
  if (!q) return true;
  return (
    recipe.title.toLowerCase().includes(q) ||
    recipe.synopsis.toLowerCase().includes(q) ||
    recipe.ingredients.some((i) => i.name.toLowerCase().includes(q)) ||
    recipe.tags.some((t) => t.toLowerCase().includes(q))
  );
}

const IdParamSchema = z.object({ id: z.string().min(1).max(128) });

type ZodIssues = readonly z.core.$ZodIssue[];

function invalidRequest(c: Context, issues: ZodIssues): Response {
  return problem(c, {
    title: 'Requête invalide',
    status: 400,
    errors: issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
  });
}

/** zValidator avec réponse 400 au format problem+json. */
function validate<T extends z.ZodType>(target: 'json' | 'param' | 'query', schema: T) {
  return zValidator(target, schema, (result, c) => {
    if (!result.success) return invalidRequest(c, result.error.issues);
    return undefined;
  });
}

function notFound(c: Context): Response {
  return problem(c, { title: 'Ressource introuvable', status: 404 });
}

export function createApp({ store, importRecipe, allowedOrigins }: AppDeps) {
  const app = new Hono();

  app.use('*', logger());
  app.use('*', secureHeaders());
  app.use(
    '*',
    cors({
      origin: (origin) => (allowedOrigins.includes(origin) ? origin : null),
      allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      allowHeaders: ['Content-Type'],
    }),
  );
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => problem(c, { title: 'Corps de requête trop volumineux', status: 413 }),
    }),
  );

  app.get('/api/health', (c) => c.json({ status: 'ok' }));

  app.post('/api/recipes/import-url', validate('json', ImportUrlSchema), async (c) => {
    try {
      return c.json(await importRecipe(c.req.valid('json').url));
    } catch (error) {
      if (error instanceof ImportFailure) {
        return problem(c, { title: 'Import impossible', status: 422, detail: error.message });
      }
      throw error;
    }
  });

  app.get('/api/recipes', validate('query', ListQuerySchema), async (c) => {
    const query = c.req.valid('query');
    return c.json((await store.getAll()).filter((r) => matchesQuery(r, query)));
  });

  app.get('/api/recipes/:id', validate('param', IdParamSchema), async (c) => {
    const recipe = await store.getById(c.req.valid('param').id);
    return recipe ? c.json(recipe) : notFound(c);
  });

  app.post('/api/recipes', validate('json', CreateRecipeSchema), async (c) =>
    c.json(await store.create(c.req.valid('json')), 201),
  );

  app.put(
    '/api/recipes/:id',
    validate('param', IdParamSchema),
    validate('json', UpdateRecipeSchema),
    async (c) => {
      const updated = await store.update(c.req.valid('param').id, c.req.valid('json'));
      return updated ? c.json(updated) : notFound(c);
    },
  );

  app.delete('/api/recipes/:id', validate('param', IdParamSchema), async (c) => {
    const { id } = c.req.valid('param');
    return (await store.delete(id)) ? c.json({ id }) : notFound(c);
  });

  app.patch('/api/recipes/:id/favorite', validate('param', IdParamSchema), async (c) => {
    const updated = await store.toggleFavorite(c.req.valid('param').id);
    return updated ? c.json(updated) : notFound(c);
  });

  app.notFound(notFound);

  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return problem(c, { title: error.message || 'Requête refusée', status: error.status });
    }
    console.error('Erreur non gérée', { path: c.req.path, method: c.req.method, error });
    return problem(c, { title: 'Erreur interne', status: 500 });
  });

  return app;
}

export type AppType = ReturnType<typeof createApp>;
