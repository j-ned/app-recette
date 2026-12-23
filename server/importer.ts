import { z } from 'zod';
import {
  CreateRecipeInput,
  RecipeCategory,
  RecipeDifficulty,
  RecipeStep,
} from '../src/app/core/models/recipe.model.js';
import { ImportFailure } from './errors.js';
import { decodeHtmlEntities } from './html-entities.js';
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

const ISO_DURATION = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/;

/**
 * Convertit une durée ISO 8601 (ex: PT25M, PT1H30M) en minutes
 */
export function parseIsoDurationToMinutes(duration?: string): number {
  const match = ISO_DURATION.exec(duration ?? '');
  if (!match) return 0;
  const days = parseInt(match[1] || '0', 10);
  const hours = parseInt(match[2] || '0', 10);
  const minutes = parseInt(match[3] || '0', 10);
  return days * 24 * 60 + hours * 60 + minutes;
}

const DEFAULT_PREP_MINUTES = 20;
const DEFAULT_COOK_MINUTES = 25;

/**
 * Une durée nulle est une réponse (une mayonnaise ne cuit pas), sauf si l'autre l'est aussi : le
 * site a alors laissé les deux vides.
 */
function timesFrom({ prepTime, cookTime }: JsonLdRecipe): { prep: number; cook: number } {
  const prep = parseIsoDurationToMinutes(prepTime);
  const cook = parseIsoDurationToMinutes(cookTime);
  const states = (duration: string | undefined) => ISO_DURATION.test(duration ?? '');
  const known = prep + cook > 0;
  return {
    prep: known && states(prepTime) ? prep : DEFAULT_PREP_MINUTES,
    cook: known && states(cookTime) ? cook : DEFAULT_COOK_MINUTES,
  };
}

const NUMBER = String.raw`\d+ \d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?`;
const SPOON = String.raw`(?:à|a) ?(?:soupe|café|thé|s\.?|c\.?)`;
const UNIT = [
  'kg|mg|g|k|kilos?|grammes?',
  'ml|cl|dl|l|litres?|(?:milli|centi|déci)litres?',
  String.raw`(?:cuill[eè]res?|cuill?\.?|c\.?) ?${SPOON}`,
  'pièces?|pincées?|sachets?|pots?|branches?|gousses?|tranches?|feuilles?|boîtes?|tasses?',
].join('|');

/**
 * Quantité, unité, équivalence entre parenthèses, puis le nom. L'unité doit finir le mot : les
 * « gousses » ne sont pas des grammes, ni les « lardons » des litres.
 */
const INGREDIENT_LINE = new RegExp(
  String.raw`^((?:${NUMBER})(?: ?(?:-|à) ?(?:${NUMBER}))?(?: ?(?:${UNIT})(?![\p{L}\d'’])(?: \(\d[^)]*\))?)?)` +
    String.raw` ?(?:de la |de l['’] ?|d['’] ?|de |du |des )?(.+)$`,
  'iu',
);

/** « ½ » s'écrit « 1/2 », détaché du nombre entier qui le précède. */
const spellFractions = (line: string): string =>
  line.replace(
    /(\d ?)?([¼-¾⅐-⅞])/gu,
    (_match, whole: string | undefined, fraction: string) =>
      (whole ? `${whole.trim()} ` : '') + fraction.normalize('NFKD').replace('\u2044', '/'),
  );

/** « 1 1/2 » s'écrit « 1,5 » : un seul nombre, que la mise à l'échelle des portions sait multiplier. */
const joinMixedNumbers = (amount: string): string =>
  amount.replace(
    /(?<!\d)(\d+) (\d+)\/(\d+)/g,
    (written, whole: string, numerator: string, denominator: string) => {
      const value = Number(whole) + Number(numerator) / Number(denominator);
      return Number.isFinite(value)
        ? String(Math.round(value * 100) / 100).replace('.', ',')
        : written;
    },
  );

/** « 1 k 250 » ou « 1 kg 250 g » s'écrit « 1,25 kg » : un seul nombre, à l'échelle des portions. */
const joinKilosAndGrams = (line: string): string =>
  line.replace(
    /^(\d{1,3}) ?(?:kg|k|kilos?) ?(\d{3})(?: ?(?:grammes?|g))?(?![\p{L}\d])/iu,
    (_written, kilos: string, grams: string) =>
      `${String(Number(kilos) + Number(grams) / 1000).replace('.', ',')} kg`,
  );

/** « 2 carotte(s) » s'accorde avec sa quantité : « 2 carottes », « 1 carotte ». */
const settlePlurals = (line: string): string => {
  const plural = Number.parseFloat(line.replace(',', '.')) >= 2;
  return line.replace(/\((s|x)\)/gi, plural ? '$1' : '');
};

const capitalized = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);

/**
 * Découpe une ligne d'ingrédient en quantité + nom
 * Ex: "250 g de farine" -> { amount: "250 g", name: "Farine" }
 */
export function parseIngredientLine(line: string): { amount: string; name: string } {
  const clean = settlePlurals(joinKilosAndGrams(spellFractions(line.replace(/\s+/g, ' ').trim())));
  const [, amount, name] = INGREDIENT_LINE.exec(clean) ?? [];
  if (amount && name) return { amount: joinMixedNumbers(amount), name: capitalized(name) };
  // Sans quantité lisible : 1
  return { amount: '1', name: capitalized(clean) };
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

const JSON_LD_TYPE = /\stype\s*=\s*["']?application\/ld\+json/i;

/**
 * Contenus des blocs JSON-LD, quels que soient les autres attributs de la balise, en un seul
 * passage : une balise jamais refermée arrête la recherche au lieu de la relancer depuis chaque
 * balise ouvrante (quadratique sur une page hostile).
 */
function* jsonLdBlocks(html: string): Generator<string> {
  const opening = /<script\b/gi;
  const closing = /<\/script>/gi;
  while (opening.exec(html) !== null) {
    const tagEnd = html.indexOf('>', opening.lastIndex);
    if (tagEnd === -1) return;
    const attributes = html.slice(opening.lastIndex, tagEnd);
    opening.lastIndex = tagEnd + 1;
    if (!JSON_LD_TYPE.test(attributes)) continue;
    closing.lastIndex = tagEnd + 1;
    const end = closing.exec(html);
    if (end === null) return;
    yield html.slice(tagEnd + 1, end.index);
    opening.lastIndex = closing.lastIndex;
  }
}

/** Nœuds d'un bloc : lui-même, ceux d'une liste ou d'un `@graph`, et le sujet d'une page. */
function jsonLdNodes(parsed: unknown): unknown[] {
  const nodes: unknown[] = [parsed];
  // La liste s'allonge pendant son parcours : chaque nœud trouvé est ouvert à son tour.
  for (const node of nodes) {
    if (Array.isArray(node)) {
      for (const item of node) nodes.push(item);
    } else if (typeof node === 'object' && node !== null) {
      if ('@graph' in node) nodes.push(node['@graph']);
      if ('mainEntity' in node) nodes.push(node.mainEntity);
    }
  }
  return nodes;
}

function isRecipeNode(node: unknown): boolean {
  if (typeof node !== 'object' || node === null || !('@type' in node)) return false;
  const type = node['@type'];
  return type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'));
}

/** Des sites laissent des entités HTML dans leurs données : tout texte lu est décodé. */
const decoded = (_key: string, value: unknown): unknown =>
  typeof value === 'string' ? decodeHtmlEntities(value) : value;

/** Premier nœud `Recipe` de la page ; un bloc JSON-LD illisible est sauté, le suivant est lu. */
function findRecipeNode(html: string): unknown {
  for (const block of jsonLdBlocks(html)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(block, decoded);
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

/** Texte et titre d'une instruction : un texte seul, ou un `HowToStep` (`text`, `name`). */
function instructionOf(entry: unknown): { text: string; title?: string } {
  if (typeof entry === 'string') return { text: entry.trim() };
  if (typeof entry !== 'object' || entry === null) return { text: '' };
  const rawText = 'text' in entry && typeof entry.text === 'string' ? entry.text : '';
  const rawName = 'name' in entry && typeof entry.name === 'string' ? entry.name : '';
  const text = rawText.trim() || rawName.trim();
  return rawName && rawText && rawName !== rawText ? { text, title: rawName.trim() } : { text };
}

/** Une section (`HowToSection`), ou une étape sans texte propre, vaut les étapes qu'elle contient. */
function stepEntries(entry: unknown): unknown[] {
  if (typeof entry !== 'object' || entry === null || 'text' in entry) return [entry];
  if (!('itemListElement' in entry) || !Array.isArray(entry.itemListElement)) return [entry];
  return entry.itemListElement.flatMap(stepEntries);
}

function stepsFrom(instructions: readonly unknown[]): RecipeStep[] {
  return instructions
    .flatMap(stepEntries)
    .map(instructionOf)
    .filter(({ text }) => text.length > 0)
    .map(({ text, title }, index) => ({
      order: index + 1,
      title: title || `Étape ${index + 1}`,
      instruction: text,
    }));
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
  const { prep: prepTimeMinutes, cook: cookTimeMinutes } = timesFrom(node);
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
    ingredients: node.recipeIngredient.map(parseIngredientLine),
    steps: stepsFrom(node.recipeInstructions),
  };
}

/** Extraction pure de la recette Schema.org (JSON-LD) ; une page qui n'en porte pas est refusée. */
export function parseRecipeHtml(html: string): CreateRecipeInput {
  const node = JsonLdRecipeSchema.safeParse(findRecipeNode(html));
  if (!node.success) throw new ImportFailure('Aucune recette trouvée sur cette page');
  return recipeFromJsonLd(node.data);
}
