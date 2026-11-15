import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { UserIdSchema } from '../auth/auth-service.js';
import type { Clock } from '../rate-limit.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  groupPath,
  groupRecipesPath,
  groupRecipesScene,
  type GroupRecipesScene,
  issueLink,
  joinWith,
} from '../testing/groups.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';
import { GroupIdSchema } from './group-store.js';

const T0 = Date.UTC(2026, 10, 14, 9, 0, 0);
const clock: Clock = { now: () => T0 };
const DEMO_IDS = INITIAL_RECIPES.map((recipe) => recipe.id);

const VisibilitySchema = z.looseObject({ visibility: z.looseObject({ kind: z.string() }) });
const IdsSchema = z.array(z.looseObject({ id: z.string() }));
const PageSchema = z.object({ items: IdsSchema, nextCursor: z.string().nullable() });

const sorted = (ids: readonly string[]) => [...ids].sort((a, b) => a.localeCompare(b));

describe('Départ, retrait et suppression d’un groupe avec des recettes de groupe', () => {
  let scene: GroupRecipesScene;
  let ana: TestSession;
  let cleo: TestSession;
  let martin: string;
  let anaRecipe: string;
  let cleoRecipe: string;

  const shareWithMartin = async (author: TestSession, title: string) => {
    const created = await scene.recipes.createInGroup(
      aCreateRecipeInput({ title }),
      UserIdSchema.parse(author.userId),
      GroupIdSchema.parse(martin),
    );
    assert(created, `recette « ${title} » refusée pour le groupe`);
    return created.id;
  };

  const visibilityFor = async (session: TestSession, recipeId: string) => {
    const res = await session.request(`/api/recipes/${recipeId}`);
    if (res.status !== 200) return res.status;
    return VisibilitySchema.parse(await res.json()).visibility.kind;
  };

  const catalogueOf = async (session: TestSession) => {
    const res = await session.request('/api/recipes');
    expect(res.status).toBe(200);
    return sorted(IdsSchema.parse(await res.json()).map(({ id }) => id));
  };

  const groupPageOf = async (session: TestSession) => {
    const res = await session.request(groupRecipesPath(martin));
    expect(res.status).toBe(200);
    return PageSchema.parse(await res.json()).items.map(({ id }) => id);
  };

  const leave = (session: TestSession) =>
    session.request(`${groupPath(martin)}/membership`, { method: 'DELETE' });

  beforeEach(async () => {
    scene = await groupRecipesScene(clock);
    ana = await openSession(scene);
    cleo = await openSession(scene, aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }));
    martin = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
    await joinWith(cleo, await issueLink(ana, martin));
    anaRecipe = await shareWithMartin(ana, 'Gratin des Martin');
    cleoRecipe = await shareWithMartin(cleo, 'Tarte de Cléo');
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('Cléo quitte le groupe : 200, sa recette lui reste privée et disparaît pour Ana, de la fiche, du catalogue et de la page du groupe', async () => {
    const res = await leave(cleo);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ outcome: 'left' });
    expect(await visibilityFor(cleo, cleoRecipe)).toBe('private');
    expect(await visibilityFor(ana, cleoRecipe)).toBe(404);
    expect(await catalogueOf(ana)).toEqual(sorted([...DEMO_IDS, anaRecipe]));
    expect(await groupPageOf(ana)).toEqual([anaRecipe]);
  });

  it('Ana, propriétaire, quitte le groupe : 200, ses recettes lui restent privées, celle de Cléo reste au groupe transmis', async () => {
    const res = await leave(ana);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ outcome: 'left' });
    expect(await visibilityFor(ana, anaRecipe)).toBe('private');
    expect(await visibilityFor(cleo, anaRecipe)).toBe(404);
    expect(await groupPageOf(cleo)).toEqual([cleoRecipe]);
  });

  it('le dernier départ supprime le groupe et rend privées les recettes qui y restaient', async () => {
    expect((await leave(cleo)).status).toBe(200);

    const res = await leave(ana);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ outcome: 'group-deleted' });
    expect(await visibilityFor(ana, anaRecipe)).toBe('private');
    expect(await visibilityFor(cleo, cleoRecipe)).toBe('private');
  });

  it('Ana retire Cléo : 204, la recette de Cléo lui reste privée, celle d’Ana reste au groupe', async () => {
    const res = await ana.request(
      `${groupPath(martin)}/members/${encodeURIComponent(cleo.userId)}`,
      {
        method: 'DELETE',
      },
    );

    expect(res.status).toBe(204);
    expect(await visibilityFor(cleo, cleoRecipe)).toBe('private');
    expect(await visibilityFor(ana, cleoRecipe)).toBe(404);
    expect(await visibilityFor(ana, anaRecipe)).toBe('group');
  });

  it('Ana supprime le groupe : 204, chaque recette reste privée à son autrice seule', async () => {
    const res = await ana.request(groupPath(martin), { method: 'DELETE' });

    expect(res.status).toBe(204);
    expect(await visibilityFor(ana, anaRecipe)).toBe('private');
    expect(await visibilityFor(cleo, cleoRecipe)).toBe('private');
    expect(await visibilityFor(ana, cleoRecipe)).toBe(404);
    expect(await visibilityFor(cleo, anaRecipe)).toBe(404);
  });
});
