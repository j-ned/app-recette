import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { z } from 'zod';
import { createStore } from './db';
import { CreateRecipeSchema, RecipeSchema } from '../src/app/core/models/recipe.model';
import { importRecipeFromUrl } from './importer';

const app = new Hono();
const store = createStore();

app.use('*', logger());
app.use(
  '*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
  }),
);

app.get('/api/health', (c) => {
  return c.json({ status: 'ok', timestamp: new Date().toISOString() });
});

const ImportUrlSchema = z.object({
  url: z.string().url('URL invalide'),
});

app.post('/api/recipes/import-url', async (c) => {
  try {
    const rawBody: unknown = await c.req.json();
    const parsed = ImportUrlSchema.safeParse(rawBody);

    if (!parsed.success) {
      return c.json({ error: 'URL invalide', details: parsed.error.issues }, 400);
    }

    const imported = await importRecipeFromUrl(parsed.data.url);
    return c.json(imported);
  } catch (error) {
    console.error('Error importing recipe from url:', error);
    return c.json(
      {
        error: 'Échec de l’importation de la recette',
        message: error instanceof Error ? error.message : 'Erreur inconnue',
      },
      500,
    );
  }
});

app.get('/api/recipes', async (c) => {
  try {
    const category = c.req.query('category');
    const search = c.req.query('q')?.toLowerCase();

    let recipes = await store.getAll();

    if (category) {
      recipes = recipes.filter((r) => r.category === category);
    }

    if (search) {
      recipes = recipes.filter(
        (r) =>
          r.title.toLowerCase().includes(search) ||
          r.synopsis.toLowerCase().includes(search) ||
          r.ingredients.some((i) => i.name.toLowerCase().includes(search)) ||
          r.tags.some((t) => t.toLowerCase().includes(search)),
      );
    }

    return c.json(recipes);
  } catch (error) {
    console.error('Error fetching recipes:', error);
    return c.json({ error: 'Failed to fetch recipes' }, 500);
  }
});

app.get('/api/recipes/:id', async (c) => {
  try {
    const id = c.req.param('id');
    const recipe = await store.getById(id);
    if (!recipe) {
      return c.json({ error: 'Recipe not found' }, 404);
    }
    return c.json(recipe);
  } catch (error) {
    console.error('Error fetching recipe by id:', error);
    return c.json({ error: 'Failed to fetch recipe' }, 500);
  }
});

app.post('/api/recipes', async (c) => {
  try {
    const rawBody: unknown = await c.req.json();
    const parsed = CreateRecipeSchema.safeParse(rawBody);

    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.issues }, 400);
    }

    const created = await store.create(parsed.data);
    return c.json(created, 201);
  } catch (error) {
    console.error('Error creating recipe:', error);
    return c.json({ error: 'Failed to create recipe' }, 500);
  }
});

app.put('/api/recipes/:id', async (c) => {
  try {
    const id = c.req.param('id');
    const rawBody: unknown = await c.req.json();
    const parsed = RecipeSchema.partial().safeParse(rawBody);

    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.issues }, 400);
    }

    const updated = await store.update(id, parsed.data);
    if (!updated) {
      return c.json({ error: 'Recipe not found' }, 404);
    }
    return c.json(updated);
  } catch (error) {
    console.error('Error updating recipe:', error);
    return c.json({ error: 'Failed to update recipe' }, 500);
  }
});

app.delete('/api/recipes/:id', async (c) => {
  try {
    const id = c.req.param('id');
    const deleted = await store.delete(id);
    if (!deleted) {
      return c.json({ error: 'Recipe not found' }, 404);
    }
    return c.json({ success: true, id });
  } catch (error) {
    console.error('Error deleting recipe:', error);
    return c.json({ error: 'Failed to delete recipe' }, 500);
  }
});

app.patch('/api/recipes/:id/favorite', async (c) => {
  try {
    const id = c.req.param('id');
    const updated = await store.toggleFavorite(id);
    if (!updated) {
      return c.json({ error: 'Recipe not found' }, 404);
    }
    return c.json(updated);
  } catch (error) {
    console.error('Error toggling favorite:', error);
    return c.json({ error: 'Failed to toggle favorite' }, 500);
  }
});

const port = Number(process.env['PORT'] ?? 3000);
console.log(`🎬 RecetteFlix Backend API démarré sur http://localhost:${port}`);

serve({
  fetch: app.fetch,
  port,
});
