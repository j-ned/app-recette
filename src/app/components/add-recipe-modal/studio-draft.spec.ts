import { NewRecipeRequestSchema, RECIPE_LIMITS } from '../../core/models/recipe.model';
import {
  type StudioDraft,
  draftFromImport,
  draftIssues,
  emptyStudioDraft,
  hasEntry,
  recipeRequestOf,
} from './studio-draft';
import { FAMILLE_MARTIN, aCreateRecipeInput } from '../../features/recipes/testing/recipe.builder';

const aFilledDraft = (overrides: Partial<StudioDraft> = {}): StudioDraft => ({
  ...emptyStudioDraft(),
  title: 'Tarte aux poireaux',
  synopsis: 'Un classique du dimanche.',
  ingredients: [
    { name: 'Poireaux', amount: '3' },
    { name: 'Lardons', amount: '200 g' },
  ],
  steps: [{ title: 'Préparation', instruction: 'Émincer les poireaux.', tip: '' }],
  ...overrides,
});

describe('Brouillon du Studio', () => {
  describe('saisie à ne pas perdre', () => {
    it('n’en voit aucune dans un formulaire vierge, même destiné à un groupe', () => {
      expect(hasEntry(emptyStudioDraft())).toBe(false);
      expect(
        hasEntry({
          ...emptyStudioDraft(),
          visibleTo: { kind: 'group', groupId: FAMILLE_MARTIN.id },
        }),
      ).toBe(false);
    });

    it.each<[string, Partial<StudioDraft>]>([
      ['un titre', { title: 'Gratin' }],
      ['une durée vidée', { cookTimeMinutes: null }],
      ['un ingrédient', { ingredients: [{ name: 'Sel', amount: '' }] }],
      ['une étape', { steps: [{ title: 'Préparation', instruction: 'Cuire.', tip: '' }] }],
    ])('en voit une dès %s', (_entry, change) => {
      expect(hasEntry({ ...emptyStudioDraft(), ...change })).toBe(true);
    });
  });

  it('ne compte pas pour une saisie ce qui vient tel quel du dernier import', () => {
    const imported = draftFromImport(aCreateRecipeInput(), { kind: 'public' });

    expect(hasEntry(imported, imported)).toBe(false);
    expect(hasEntry({ ...imported, title: 'Ma version' }, imported)).toBe(true);
  });

  it('ouvre des lignes vides à remplir quand l’import n’a ni ingrédients ni étapes', () => {
    const draft = draftFromImport(aCreateRecipeInput({ ingredients: [], steps: [] }), {
      kind: 'public',
    });

    expect(draft.ingredients).toEqual(emptyStudioDraft().ingredients);
    expect(draft.steps).toEqual(emptyStudioDraft().steps);
  });

  describe('recette envoyée', () => {
    it('est acceptée telle quelle par le contrat de création', () => {
      const request = recipeRequestOf(aFilledDraft());

      expect(NewRecipeRequestSchema.parse(request)).toEqual(request);
      expect(draftIssues(aFilledDraft())).toEqual([]);
    });

    it('retire les espaces autour des textes et découpe les étiquettes', () => {
      const request = recipeRequestOf(
        aFilledDraft({ title: '  Tarte  ', tagsString: ' Maison ,, Gourmand ,' }),
      );

      expect(request).toMatchObject({ title: 'Tarte', tags: ['Maison', 'Gourmand'] });
    });

    it('ignore les lignes d’ingrédients incomplètes et les étapes sans instruction', () => {
      const request = recipeRequestOf(
        aFilledDraft({
          ingredients: [
            { name: 'Poireaux', amount: '' },
            { name: ' Lardons ', amount: ' 200 g ' },
            { name: '', amount: '' },
          ],
          steps: [
            { title: 'Vide', instruction: '  ', tip: '' },
            { title: '', instruction: 'Enfourner.', tip: ' Four chaud ' },
          ],
        }),
      );

      expect(request).toMatchObject({
        ingredients: [{ name: 'Lardons', amount: '200 g' }],
        steps: [{ order: 1, title: 'Étape 1', instruction: 'Enfourner.', tip: 'Four chaud' }],
      });
    });
  });

  describe('erreurs', () => {
    it.each<[string, Partial<StudioDraft>, ReturnType<typeof draftIssues>]>([
      [
        'un titre trop court',
        { title: ' T ' },
        [
          {
            target: { kind: 'field', name: 'title' },
            message: 'Le titre doit comporter au moins 2 caractères',
          },
        ],
      ],
      [
        'un synopsis trop court',
        { synopsis: 'Bon' },
        [
          {
            target: { kind: 'field', name: 'synopsis' },
            message: 'Le synopsis doit comporter au moins 5 caractères',
          },
        ],
      ],
      [
        'une image qui n’est pas en https',
        { imageUrl: 'http://images.example.org/tarte.jpg' },
        [{ target: { kind: 'field', name: 'imageUrl' }, message: 'URL de photo invalide' }],
      ],
      [
        'une durée vidée',
        { prepTimeMinutes: null },
        [{ target: { kind: 'field', name: 'prepTimeMinutes' }, message: 'Indiquez un nombre.' }],
      ],
      [
        'une étiquette trop longue',
        { tagsString: `Maison, ${'é'.repeat(RECIPE_LIMITS.tag + 1)}` },
        [
          {
            target: { kind: 'field', name: 'tagsString' },
            message: `${String(RECIPE_LIMITS.tag)} caractères au plus`,
          },
        ],
      ],
      [
        'aucun ingrédient complet',
        { ingredients: [{ name: 'Poireaux', amount: '' }] },
        [
          {
            target: { kind: 'field', name: 'ingredients' },
            message: 'Au moins un ingrédient requis',
          },
        ],
      ],
      [
        'aucune étape rédigée',
        { steps: [{ title: 'Préparation', instruction: '', tip: '' }] },
        [{ target: { kind: 'field', name: 'steps' }, message: 'Au moins une étape requise' }],
      ],
    ])('signale %s sur son champ', (_case, overrides, expected) => {
      expect(draftIssues(aFilledDraft(overrides))).toEqual(expected);
    });

    it('signale zéro convive sur le champ des convives', () => {
      expect(draftIssues(aFilledDraft({ servings: 0 })).map((issue) => issue.target)).toEqual([
        { kind: 'field', name: 'servings' },
      ]);
    });

    it('rattache une erreur de ligne à la ligne saisie, pas à son rang après tri des lignes vides', () => {
      const tooLong = 'é'.repeat(RECIPE_LIMITS.label + 1);

      const issues = draftIssues(
        aFilledDraft({
          ingredients: [
            { name: '', amount: '' },
            { name: tooLong, amount: '200 g' },
          ],
          steps: [
            { title: '', instruction: '', tip: '' },
            { title: tooLong, instruction: 'Enfourner.', tip: '' },
          ],
        }),
      );

      const message = `${String(RECIPE_LIMITS.label)} caractères au plus`;
      expect(issues).toEqual([
        { target: { kind: 'ingredient', line: 1, column: 'name' }, message },
        { target: { kind: 'step', line: 1, column: 'title' }, message },
      ]);
    });
  });

  describe('import', () => {
    it('remplit le brouillon depuis la recette extraite et garde la visibilité choisie', () => {
      const imported = aCreateRecipeInput({
        title: 'Tarte de Mamie',
        tags: ['Tarte', 'Familial'],
        ingredients: [{ name: 'Poireaux', amount: '3' }],
        steps: [
          { order: 1, instruction: 'Émincer.' },
          { order: 2, title: '', instruction: 'Enfourner.', tip: 'Four chaud' },
        ],
      });
      const visibleTo = { kind: 'group', groupId: FAMILLE_MARTIN.id } as const;

      const draft = draftFromImport(imported, visibleTo);

      expect(draft).toMatchObject({
        title: 'Tarte de Mamie',
        tagsString: 'Tarte, Familial',
        ingredients: [{ name: 'Poireaux', amount: '3' }],
        steps: [
          { title: 'Étape 1', instruction: 'Émincer.', tip: '' },
          { title: 'Étape 2', instruction: 'Enfourner.', tip: 'Four chaud' },
        ],
        visibleTo,
      });
      expect(draftIssues(draft)).toEqual([]);
    });
  });
});
