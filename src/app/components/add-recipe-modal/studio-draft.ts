import {
  type CreateRecipeInput,
  type NewRecipeRequest,
  NewRecipeRequestSchema,
  type RecipeCategory,
  type RecipeDifficulty,
} from '../../core/models/recipe.model';
import type { VisibleTo } from '../../core/models/recipe-visibility.model';

export interface IngredientLine {
  readonly name: string;
  readonly amount: string;
}

export interface StepLine {
  readonly title: string;
  readonly instruction: string;
  readonly tip: string;
}

/** Ce que la personne saisit ; `null` : champ numérique vidé. */
export interface StudioDraft {
  readonly title: string;
  readonly synopsis: string;
  readonly imageUrl: string;
  readonly category: RecipeCategory;
  readonly difficulty: RecipeDifficulty;
  readonly prepTimeMinutes: number | null;
  readonly cookTimeMinutes: number | null;
  readonly servings: number | null;
  readonly tagsString: string;
  readonly ingredients: readonly IngredientLine[];
  readonly steps: readonly StepLine[];
  readonly visibleTo: VisibleTo;
}

const DRAFT_FIELDS = [
  'title',
  'synopsis',
  'imageUrl',
  'category',
  'difficulty',
  'prepTimeMinutes',
  'cookTimeMinutes',
  'servings',
  'tagsString',
  'ingredients',
  'steps',
  'visibleTo',
] as const satisfies readonly (keyof StudioDraft)[];

type DraftField = (typeof DRAFT_FIELDS)[number];
type IngredientColumn = keyof IngredientLine;
type StepColumn = keyof StepLine;

/** Champ du brouillon qui porte une erreur ; `line` : rang de la ligne telle que saisie. */
export type DraftTarget =
  | { readonly kind: 'form' }
  | { readonly kind: 'field'; readonly name: DraftField }
  | { readonly kind: 'ingredient'; readonly line: number; readonly column: IngredientColumn }
  | { readonly kind: 'step'; readonly line: number; readonly column: StepColumn };

export interface DraftIssue {
  readonly target: DraftTarget;
  readonly message: string;
}

const DEFAULT_IMAGE =
  'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1200&q=80';

export function emptyStudioDraft(): StudioDraft {
  return {
    title: '',
    synopsis: '',
    imageUrl: DEFAULT_IMAGE,
    category: 'Tendances',
    difficulty: 'Facile',
    prepTimeMinutes: 15,
    cookTimeMinutes: 20,
    servings: 4,
    tagsString: 'Maison, Gourmand',
    ingredients: [
      { name: '', amount: '' },
      { name: '', amount: '' },
    ],
    steps: [{ title: 'Préparation', instruction: '', tip: '' }],
    visibleTo: { kind: 'public' },
  };
}

/**
 * Le brouillon porte quelque chose de plus que son point de départ : le formulaire vierge ou, si on
 * le donne, le dernier import. La cible du partage ne compte pas : l'adresse de la page peut la
 * proposer d'elle-même.
 */
export function hasEntry(draft: StudioDraft, start = emptyStudioDraft()): boolean {
  return DRAFT_FIELDS.some(
    (field) =>
      field !== 'visibleTo' && JSON.stringify(draft[field]) !== JSON.stringify(start[field]),
  );
}

/** Ce que le site n'a pas fourni reste à remplir, sur les lignes d'un formulaire vierge. */
export function draftFromImport(imported: CreateRecipeInput, visibleTo: VisibleTo): StudioDraft {
  const blank = emptyStudioDraft();
  const ingredients = imported.ingredients.map(({ name, amount }) => ({ name, amount }));
  const steps = imported.steps.map((step) => ({
    title: step.title || `Étape ${String(step.order)}`,
    instruction: step.instruction,
    tip: step.tip ?? '',
  }));
  return {
    title: imported.title,
    synopsis: imported.synopsis,
    imageUrl: imported.imageUrl,
    category: imported.category,
    difficulty: imported.difficulty,
    prepTimeMinutes: imported.prepTimeMinutes,
    cookTimeMinutes: imported.cookTimeMinutes,
    servings: imported.servings,
    tagsString: imported.tags.join(', '),
    ingredients: ingredients.length > 0 ? ingredients : blank.ingredients,
    steps: steps.length > 0 ? steps : blank.steps,
    visibleTo,
  };
}

interface KeptLine<T> {
  /** Rang de la ligne dans le brouillon. */
  readonly line: number;
  readonly value: T;
}

function keptIngredients(
  draft: StudioDraft,
): readonly KeptLine<Record<IngredientColumn, string>>[] {
  return draft.ingredients
    .map(({ name, amount }, line) => ({
      line,
      value: { name: name.trim(), amount: amount.trim() },
    }))
    .filter(({ value }) => value.name.length > 0 && value.amount.length > 0);
}

function keptSteps(draft: StudioDraft): readonly KeptLine<Record<StepColumn, string>>[] {
  return draft.steps
    .map(({ title, instruction, tip }, line) => ({
      line,
      value: { title: title.trim(), instruction: instruction.trim(), tip: tip.trim() },
    }))
    .filter(({ value }) => value.instruction.length > 0);
}

/** Recette à envoyer : textes nettoyés, lignes vides écartées. À valider avant envoi. */
export function recipeRequestOf(draft: StudioDraft): unknown {
  return {
    title: draft.title.trim(),
    synopsis: draft.synopsis.trim(),
    category: draft.category,
    imageUrl: draft.imageUrl.trim(),
    prepTimeMinutes: draft.prepTimeMinutes,
    cookTimeMinutes: draft.cookTimeMinutes,
    servings: draft.servings,
    difficulty: draft.difficulty,
    tags: draft.tagsString
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0),
    ingredients: keptIngredients(draft).map(({ value }) => value),
    steps: keptSteps(draft).map(({ value }, index) => ({
      order: index + 1,
      title: value.title || `Étape ${String(index + 1)}`,
      instruction: value.instruction,
      ...(value.tip ? { tip: value.tip } : {}),
    })),
    visibleTo: draft.visibleTo,
  };
}

const NUMBER_FIELDS: ReadonlySet<PropertyKey> = new Set<DraftField>([
  'prepTimeMinutes',
  'cookTimeMinutes',
  'servings',
]);
const INGREDIENT_COLUMNS: readonly PropertyKey[] = ['name', 'amount'] satisfies IngredientColumn[];
const STEP_COLUMNS: readonly PropertyKey[] = ['title', 'instruction', 'tip'] satisfies StepColumn[];

const isDraftField = (key: PropertyKey | undefined): key is DraftField =>
  DRAFT_FIELDS.some((field) => field === key);
const isIngredientColumn = (key: PropertyKey | undefined): key is IngredientColumn =>
  INGREDIENT_COLUMNS.includes(key ?? '');
const isStepColumn = (key: PropertyKey | undefined): key is StepColumn =>
  STEP_COLUMNS.includes(key ?? '');

function lineOf(kept: readonly KeptLine<unknown>[], rank: PropertyKey | undefined): number | null {
  return typeof rank === 'number' ? (kept[rank]?.line ?? null) : null;
}

function targetOf(draft: StudioDraft, path: readonly PropertyKey[]): DraftTarget {
  const [field, rank, column] = path;
  if (field === 'tags') return { kind: 'field', name: 'tagsString' };
  if (field === 'ingredients' && isIngredientColumn(column)) {
    const line = lineOf(keptIngredients(draft), rank);
    if (line !== null) return { kind: 'ingredient', line, column };
  }
  if (field === 'steps' && isStepColumn(column)) {
    const line = lineOf(keptSteps(draft), rank);
    if (line !== null) return { kind: 'step', line, column };
  }
  return isDraftField(field) ? { kind: 'field', name: field } : { kind: 'form' };
}

type ParsedDraft =
  | { readonly ok: true; readonly request: NewRecipeRequest }
  | { readonly ok: false; readonly issues: readonly DraftIssue[] };

/** La recette à envoyer, ou ses erreurs rattachées au champ où la personne peut les corriger. */
export function parseDraft(draft: StudioDraft): ParsedDraft {
  const parsed = NewRecipeRequestSchema.safeParse(recipeRequestOf(draft));
  if (parsed.success) return { ok: true, request: parsed.data };
  return {
    ok: false,
    issues: parsed.error.issues.map((issue) => ({
      target: targetOf(draft, issue.path),
      message:
        issue.code === 'invalid_type' && NUMBER_FIELDS.has(issue.path[0] ?? '')
          ? 'Indiquez un nombre.'
          : issue.message,
    })),
  };
}

export function draftIssues(draft: StudioDraft): readonly DraftIssue[] {
  const parsed = parseDraft(draft);
  return parsed.ok ? [] : parsed.issues;
}
