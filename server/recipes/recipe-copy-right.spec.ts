import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { RecipeSchema } from '../../src/app/core/models/recipe.model.js';
import type { Clock } from '../rate-limit.js';
import { openAdminSession } from '../testing/admin.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  groupPath,
  groupRecipesScene,
  type GroupRecipesScene,
  issueLink,
  joinWith,
  jsonRequest,
} from '../testing/groups.js';
import { hideRecipe } from '../testing/moderation.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';

const clock: Clock = { now: () => Date.UTC(2026, 10, 16, 9, 0, 30) };

const [DEMO_RECIPE] = INITIAL_RECIPES;
assert(DEMO_RECIPE, 'recette de démonstration attendue');
const DEMO_IDS = INITIAL_RECIPES.map(({ id }) => id);

const ViewSchema = z.looseObject({ id: z.string(), canCopy: z.boolean().optional() });
const IdSchema = z.object({ id: z.string() });

const recipePath = (id: string) => `/api/recipes/${encodeURIComponent(id)}`;

describe('Droit de copie (canCopy) dans la vue d’une recette', () => {
  let scene: GroupRecipesScene;
  let ana: TestSession;
  let cleo: TestSession;
  let admin: TestSession;
  let tarte: string;
  let hiddenTarte: string;
  let groupRecipe: string;
  let privateRecipe: string;

  const created = async (session: TestSession, body: object) => {
    const res = await session.request('/api/recipes', jsonRequest('POST', body));
    assert(res.status === 201, `création refusée (${String(res.status)})`);
    return IdSchema.parse(await res.json()).id;
  };

  const request = (session: TestSession | null, path: string) =>
    session ? session.request(path) : scene.app.request(path);

  const catalogueOf = async (session: TestSession | null) => {
    const res = await request(session, '/api/recipes');
    assert(res.status === 200, `catalogue illisible (${String(res.status)})`);
    return z.array(ViewSchema).parse(await res.json());
  };

  const demoRightsFor = async (session: TestSession | null) =>
    Object.fromEntries(
      (await catalogueOf(session))
        .filter(({ id }) => DEMO_IDS.includes(id))
        .map(({ id, canCopy }) => [id, canCopy]),
    );

  const canCopyOn = async (session: TestSession | null, id: string) => {
    const res = await request(session, recipePath(id));
    assert(res.status === 200, `fiche ${id} illisible (${String(res.status)})`);
    return ViewSchema.parse(await res.json()).canCopy;
  };

  beforeEach(async () => {
    scene = await groupRecipesScene(clock);
    ana = await openSession(scene);
    cleo = await openSession(scene, aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }));
    admin = await openAdminSession(scene);
    const martin = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
    await joinWith(cleo, await issueLink(ana, martin));
    tarte = await created(ana, aCreateRecipeInput({ title: 'Tarte Tatin d’Ana' }));
    hiddenTarte = await created(ana, aCreateRecipeInput({ title: 'Tarte masquée d’Ana' }));
    await hideRecipe(admin, hiddenTarte);
    groupRecipe = await created(ana, {
      ...aCreateRecipeInput({ title: 'Gratin des Martin' }),
      visibleTo: { kind: 'group', groupId: martin },
    });
    const drafts = await createGroup(ana, aCreateGroupInput({ name: 'Brouillons' }));
    privateRecipe = await created(ana, {
      ...aCreateRecipeInput({ title: 'Carnet d’Ana' }),
      visibleTo: { kind: 'group', groupId: drafts },
    });
    const left = await ana.request(`${groupPath(drafts)}/membership`, { method: 'DELETE' });
    assert(left.status === 200, 'départ des brouillons refusé');
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it.each([
    ['à Cléo, membre connectée', () => cleo],
    ['à l’admin', () => admin],
  ])('accorde la copie de chaque démonstration du catalogue %s', async (_case, reader) => {
    expect(await demoRightsFor(reader())).toEqual(
      Object.fromEntries(DEMO_IDS.map((id) => [id, true])),
    );
  });

  it('refuse au visiteur la copie de chaque démonstration du catalogue', async () => {
    expect(await demoRightsFor(null)).toEqual(
      Object.fromEntries(DEMO_IDS.map((id) => [id, false])),
    );
  });

  it('accorde la copie à l’autrice sur sa seule recette publique non masquée', async () => {
    const rights = {
      tarte: await canCopyOn(ana, tarte),
      hiddenTarte: await canCopyOn(ana, hiddenTarte),
      groupRecipe: await canCopyOn(ana, groupRecipe),
      privateRecipe: await canCopyOn(ana, privateRecipe),
    };

    expect(rights).toEqual({
      tarte: true,
      hiddenTarte: false,
      groupRecipe: false,
      privateRecipe: false,
    });
  });

  it.each([
    ['à Cléo', () => cleo],
    ['à l’admin', () => admin],
  ])('refuse %s la copie de la recette publique d’Ana', async (_case, reader) => {
    expect(await canCopyOn(reader(), tarte)).toBe(false);
  });

  it('refuse à l’admin la copie d’une démonstration masquée, qu’elle lit encore', async () => {
    await hideRecipe(admin, DEMO_RECIPE.id);

    expect(await canCopyOn(admin, DEMO_RECIPE.id)).toBe(false);
  });

  it('ne sert dans le catalogue que les champs de la vue publique, sans aucun auteur', async () => {
    const items = z
      .array(z.record(z.string(), z.unknown()))
      .parse(await (await cleo.request('/api/recipes')).json());

    const foreign = items.flatMap((item) =>
      Object.keys(item).filter((key) => !(key in RecipeSchema.shape)),
    );

    expect(items.length).toBeGreaterThan(DEMO_IDS.length);
    expect(foreign).toEqual([]);
  });
});
