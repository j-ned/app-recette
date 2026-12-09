import { z } from 'zod';
import {
  CreateRecipeInput,
  RecipeCategory,
  RecipeDifficulty,
  RecipeIngredient,
  RecipeStep,
} from '../src/app/core/models/recipe.model.js';
import { fetchPublicHtml } from './safe-fetch.js';

export { ImportFailure } from './errors.js';

const isString = (value: unknown): value is string => typeof value === 'string';

const text = z.string().optional().catch(undefined);
const textList = z
  .array(z.unknown())
  .transform((items) => items.filter(isString))
  .catch([]);
const imageRef = z.union([z.string(), z.object({ url: z.string().optional() })]);

/**
 * Nœud `Recipe` d'une page tierce. Un champ d'une autre forme que celle attendue est tenu pour
 * absent : une page mal balisée donne une recette incomplète à corriger, pas un import en échec.
 */
const JsonLdRecipeSchema = z.object({
  name: text,
  description: text,
  image: z
    .union([imageRef, z.array(imageRef)])
    .optional()
    .catch(undefined),
  recipeIngredient: textList,
  /** Forme libre côté sites : chaque entrée est narrowée à l'usage. */
  recipeInstructions: z.array(z.unknown()).catch([]),
  prepTime: text,
  cookTime: text,
  recipeYield: z
    .union([z.string(), z.number(), z.array(z.unknown())])
    .optional()
    .catch(undefined),
  keywords: z.union([z.string(), textList]).optional().catch(undefined),
});

type JsonLdRecipe = z.infer<typeof JsonLdRecipeSchema>;

/**
 * Convertit une durée ISO 8601 (ex: PT25M, PT1H30M) en minutes
 */
export function parseIsoDurationToMinutes(duration?: string): number {
  if (!duration || typeof duration !== 'string') return 0;
  const match = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(duration);
  if (!match) return 0;
  const days = parseInt(match[1] || '0', 10);
  const hours = parseInt(match[2] || '0', 10);
  const minutes = parseInt(match[3] || '0', 10);
  return days * 24 * 60 + hours * 60 + minutes;
}

/**
 * Découpe une ligne d'ingrédient en quantité + nom
 * Ex: "250 g de farine" -> { amount: "250 g", name: "Farine" }
 */
export function parseIngredientLine(line: string): { amount: string; name: string } {
  const clean = line.replace(/\s+/g, ' ').trim();

  // Motif quantité + unité + ingrédient
  // Ex: "250 g de farine", "2 cuillères à soupe d'huile", "1 pincée de sel", "4 œufs"
  const match =
    /^(\d+(?:[.,]\d+)?(?:\s*-\s*\d+)?\s*(?:g|kg|ml|cl|l|c\.?\s*à\s*s\.?|c\.?\s*à\s*c\.?|cuillères?\s+à\s+(?:soupe|café)|pincées?|sachets?|pots?|branches?|gousses?|tranches?|feuilles?|boîtes?)?)\s*(?:d['’]|de\s+|du\s+|des\s+)?(.+)$/i.exec(
      clean,
    );

  if (match?.[1] && match[2]) {
    const rawName = match[2].trim();
    const capitalized = rawName.charAt(0).toUpperCase() + rawName.slice(1);
    return {
      amount: match[1].trim(),
      name: capitalized,
    };
  }

  // Fallback si pas de motif détecté : quantité 1
  return {
    amount: '1',
    name: clean.charAt(0).toUpperCase() + clean.slice(1),
  };
}

/** Règles lues dans l'ordre : la première dont un mot figure dans le titre ou les mots-clés gagne. */
const CATEGORY_BEFORE_EXPRESS: readonly (readonly [RecipeCategory, readonly string[]])[] = [
  [
    'Desserts & Douceurs',
    [
      'chocolat',
      'gâteau',
      'tarte aux pommes',
      'dessert',
      'crêpe',
      'mousse',
      'tiramisu',
      'biscuit',
      'muffin',
      'financier',
    ],
  ],
  [
    'Saveurs du Monde',
    ['curry', 'ramen', 'wok', 'taco', 'fajita', 'sushi', 'asiatique', 'mexicain', 'indien'],
  ],
  ['Végétarien', ['végétarien', 'vegan', 'tofu', 'salade composée']],
];

const TERROIR_WORDS: readonly string[] = [
  'tarte',
  'quiche',
  'poireaux',
  'bourguignon',
  'blanquette',
  'gratin',
  'ragoût',
  'mijoté',
  'terroir',
];

const EXPRESS_MAX_MINUTES = 20;

/**
 * Déduit une catégorie RecetteFlix à partir du titre et des mots-clés
 */
export function inferCategory(
  title: string,
  keywords: string[] = [],
  totalTime = 30,
): RecipeCategory {
  const searched = `${title} ${keywords.join(' ')}`.toLowerCase();
  const mentions = (words: readonly string[]) => words.some((word) => searched.includes(word));

  const themed = CATEGORY_BEFORE_EXPRESS.find(([, words]) => mentions(words));
  if (themed) return themed[0];
  if (totalTime <= EXPRESS_MAX_MINUTES) return 'Express (<20m)';
  return mentions(TERROIR_WORDS) ? 'Classiques & Terroir' : 'Tendances';
}

const DEFAULT_IMAGE =
  'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1200&q=80';
const DEFAULT_INGREDIENT: RecipeIngredient = {
  name: 'Ingrédients selon la recette originale',
  amount: '1',
};
const DEFAULT_SERVINGS = 4;

const isVideo = (url: string): boolean =>
  url.endsWith('.mp4') ||
  url.endsWith('.webm') ||
  url.includes('youtube.com') ||
  url.includes('vimeo.com');

/**
 * Extrait une image valide en éliminant toute vidéo
 */
function extractCleanImage(imageField: JsonLdRecipe['image']): string {
  const first = Array.isArray(imageField) ? imageField[0] : imageField;
  const candidateUrl = (typeof first === 'string' ? first : first?.url) ?? '';
  return candidateUrl === '' || isVideo(candidateUrl) ? DEFAULT_IMAGE : candidateUrl;
}

/** Récupère une page publique (anti-SSRF) et en extrait la recette. */
export async function importRecipeFromUrl(
  url: string,
  fetchHtml: (url: string) => Promise<string> = fetchPublicHtml,
): Promise<CreateRecipeInput> {
  return parseRecipeHtml(await fetchHtml(url));
}

const MAX_IMPORTED_TITLE_LENGTH = 300;

/**
 * Contenus des blocs JSON-LD, en un seul passage : une balise jamais refermée arrête la recherche
 * au lieu de la relancer depuis chaque balise ouvrante (quadratique sur une page hostile).
 */
function* jsonLdBlocks(html: string): Generator<string> {
  const opening = /<script\s+type=["']application\/ld\+json["']>/gi;
  const closing = /<\/script>/gi;
  while (opening.exec(html) !== null) {
    closing.lastIndex = opening.lastIndex;
    const end = closing.exec(html);
    if (end === null) return;
    yield html.slice(opening.lastIndex, end.index);
    opening.lastIndex = closing.lastIndex;
  }
}

/** Un bloc porte un nœud, une liste de nœuds, ou un `@graph` qui les regroupe. */
function jsonLdNodes(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  if (typeof parsed === 'object' && parsed !== null && '@graph' in parsed) {
    const graph = parsed['@graph'];
    if (Array.isArray(graph)) return graph;
  }
  return [parsed];
}

function isRecipeNode(node: unknown): boolean {
  if (typeof node !== 'object' || node === null || !('@type' in node)) return false;
  const type = node['@type'];
  return type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'));
}

/** Premier nœud `Recipe` de la page ; un bloc JSON-LD illisible est sauté, le suivant est lu. */
function findRecipeNode(html: string): unknown {
  for (const block of jsonLdBlocks(html)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(block);
    } catch {
      continue;
    }
    const recipe = jsonLdNodes(parsed).find(isRecipeNode);
    if (recipe !== undefined) return recipe;
  }
  return undefined;
}

/**
 * Retire les suffixes commerciaux comme " : la meilleure recette", " - Marmiton".
 * Sans `\s*` en tête et sur un titre borné : le motif d'origine était quadratique en espaces.
 */
function cleanTitle(name: string | undefined): string {
  return (name || 'Recette importée')
    .trim()
    .slice(0, MAX_IMPORTED_TITLE_LENGTH)
    .replace(/:\s*la meilleure recette.*$/i, '')
    .replace(/-\s*Marmiton.*$/i, '')
    .replace(/-\s*750g.*$/i, '')
    .trim();
}

function servingsFrom(recipeYield: JsonLdRecipe['recipeYield']): number {
  const first: unknown = Array.isArray(recipeYield) ? recipeYield[0] : recipeYield;
  if ((typeof first !== 'string' && typeof first !== 'number') || first === 0) {
    return DEFAULT_SERVINGS;
  }
  const count = /\d+/.exec(String(first));
  return count ? parseInt(count[0], 10) : DEFAULT_SERVINGS;
}

function ingredientsFrom(lines: readonly string[]): RecipeIngredient[] {
  const ingredients = lines.map((line) => parseIngredientLine(line));
  return ingredients.length > 0 ? ingredients : [DEFAULT_INGREDIENT];
}

/** Texte et titre d'une instruction : un texte seul, ou un `HowToStep` (`text`, `name`). */
function instructionOf(entry: unknown): { text: string; title?: string } {
  if (typeof entry === 'string') return { text: entry.trim() };
  if (typeof entry !== 'object' || entry === null) return { text: '' };
  const rawText = 'text' in entry && typeof entry.text === 'string' ? entry.text : '';
  const rawName = 'name' in entry && typeof entry.name === 'string' ? entry.name : '';
  const text = rawText.trim() || rawName.trim();
  return rawName && rawText && rawName !== rawText ? { text, title: rawName.trim() } : { text };
}

function stepsFrom(instructions: readonly unknown[]): RecipeStep[] {
  const steps = instructions
    .map(instructionOf)
    .filter(({ text }) => text.length > 0)
    .map(({ text, title }, index) => ({
      order: index + 1,
      title: title || `Étape ${index + 1}`,
      instruction: text,
    }));
  if (steps.length > 0) return steps;
  return [
    {
      order: 1,
      title: 'Préparation',
      instruction: 'Suivez la préparation selon vos préférences et enfournez au moment voulu.',
    },
  ];
}

function tagsFrom(keywords: JsonLdRecipe['keywords']): string[] {
  const raw = typeof keywords === 'string' ? keywords.split(',') : (keywords ?? []);
  const tags = raw
    .map((keyword) => keyword.trim())
    .filter((keyword) => keyword.length > 0 && keyword.length < 30)
    .slice(0, 5);
  return tags.includes('Importé') ? tags : ['Importé', ...tags];
}

function recipeFromJsonLd(node: JsonLdRecipe): CreateRecipeInput {
  const title = cleanTitle(node.name);
  const prepTimeMinutes = parseIsoDurationToMinutes(node.prepTime) || 20;
  const cookTimeMinutes = parseIsoDurationToMinutes(node.cookTime) || 25;
  const totalTime = prepTimeMinutes + cookTimeMinutes;
  const tags = tagsFrom(node.keywords);
  const difficulty: RecipeDifficulty = totalTime > 60 ? 'Moyen' : 'Facile';

  return {
    title,
    synopsis:
      node.description || `Délicieuse recette de ${title} importée avec soin sur RecetteFlix.`,
    category: inferCategory(title, tags, totalTime),
    imageUrl: extractCleanImage(node.image),
    prepTimeMinutes,
    cookTimeMinutes,
    servings: servingsFrom(node.recipeYield),
    difficulty,
    tags,
    ingredients: ingredientsFrom(node.recipeIngredient),
    steps: stepsFrom(node.recipeInstructions),
  };
}

const openGraph = (html: string, property: string): string | undefined =>
  new RegExp(`<meta\\s+property=["']og:${property}["']\\s+content=["'](.*?)["']`, 'i')
    .exec(html)?.[1]
    ?.trim();

/** Repli sans Schema.org : titre, description et image OpenGraph. */
function recipeFromOpenGraph(html: string): CreateRecipeInput {
  return {
    title: openGraph(html, 'title') ?? 'Recette importée',
    synopsis: openGraph(html, 'description') ?? 'Recette ajoutée depuis le web.',
    category: 'Tendances',
    imageUrl: openGraph(html, 'image') ?? DEFAULT_IMAGE,
    prepTimeMinutes: 20,
    cookTimeMinutes: 30,
    servings: 4,
    difficulty: 'Facile',
    tags: ['Importé', 'Web'],
    ingredients: [DEFAULT_INGREDIENT],
    steps: [{ order: 1, title: 'Préparation', instruction: 'Consultez la recette source.' }],
  };
}

/** Extraction pure : Schema.org JSON-LD d'abord, OpenGraph en repli. */
export function parseRecipeHtml(html: string): CreateRecipeInput {
  const node = JsonLdRecipeSchema.safeParse(findRecipeNode(html));
  return node.success ? recipeFromJsonLd(node.data) : recipeFromOpenGraph(html);
}
