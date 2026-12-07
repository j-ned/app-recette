import {
  CreateRecipeInput,
  RecipeCategory,
  RecipeDifficulty,
} from '../src/app/core/models/recipe.model.js';
import { fetchPublicHtml } from './safe-fetch.js';

export { ImportFailure } from './errors.js';

interface JsonLdRecipe {
  '@type'?: string | string[];
  name?: string;
  description?: string;
  image?: string | string[] | { url?: string } | { url?: string }[];
  recipeIngredient?: string[];
  /** Forme libre côté sites : chaque entrée est narrowée à l'usage. */
  recipeInstructions?: unknown[];
  prepTime?: string;
  cookTime?: string;
  totalTime?: string;
  recipeYield?: string | number | string[];
  recipeCategory?: string | string[];
  keywords?: string | string[];
}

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

/**
 * Déduit une catégorie RecetteFlix à partir du titre et des mots-clés
 */
export function inferCategory(
  title: string,
  keywords: string[] = [],
  totalTime = 30,
): RecipeCategory {
  const text = `${title} ${keywords.join(' ')}`.toLowerCase();

  if (
    text.includes('chocolat') ||
    text.includes('gâteau') ||
    text.includes('tarte aux pommes') ||
    text.includes('dessert') ||
    text.includes('crêpe') ||
    text.includes('mousse') ||
    text.includes('tiramisu') ||
    text.includes('biscuit') ||
    text.includes('muffin') ||
    text.includes('financier')
  ) {
    return 'Desserts & Douceurs';
  }

  if (
    text.includes('curry') ||
    text.includes('ramen') ||
    text.includes('wok') ||
    text.includes('taco') ||
    text.includes('fajita') ||
    text.includes('sushi') ||
    text.includes('asiatique') ||
    text.includes('mexicain') ||
    text.includes('indien')
  ) {
    return 'Saveurs du Monde';
  }

  if (
    text.includes('végétarien') ||
    text.includes('vegan') ||
    text.includes('tofu') ||
    text.includes('salade composée')
  ) {
    return 'Végétarien';
  }

  if (totalTime <= 20) {
    return 'Express (<20m)';
  }

  if (
    text.includes('tarte') ||
    text.includes('quiche') ||
    text.includes('poireaux') ||
    text.includes('bourguignon') ||
    text.includes('blanquette') ||
    text.includes('gratin') ||
    text.includes('ragoût') ||
    text.includes('mijoté') ||
    text.includes('terroir')
  ) {
    return 'Classiques & Terroir';
  }

  return 'Tendances';
}

/**
 * Extrait une image valide en éliminant toute vidéo
 */
function extractCleanImage(imageField: JsonLdRecipe['image']): string {
  if (!imageField) {
    return 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1200&q=80';
  }

  let candidateUrl = '';

  if (typeof imageField === 'string') {
    candidateUrl = imageField;
  } else if (Array.isArray(imageField) && imageField.length > 0) {
    const first = imageField[0];
    candidateUrl = typeof first === 'string' ? first : first?.url || '';
  } else if (typeof imageField === 'object' && 'url' in imageField && imageField.url) {
    candidateUrl = imageField.url;
  }

  // Filtrer si c'est un format vidéo (.mp4, .webm, youtube, etc.)
  if (
    candidateUrl.endsWith('.mp4') ||
    candidateUrl.endsWith('.webm') ||
    candidateUrl.includes('youtube.com') ||
    candidateUrl.includes('vimeo.com')
  ) {
    return 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1200&q=80';
  }

  return (
    candidateUrl ||
    'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1200&q=80'
  );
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

/** Extraction pure : Schema.org JSON-LD d'abord, OpenGraph en repli. */
export function parseRecipeHtml(html: string): CreateRecipeInput {
  // 1. Chercher les blocs Schema.org JSON-LD
  let recipeLd: JsonLdRecipe | null = null;

  for (const block of jsonLdBlocks(html)) {
    try {
      const parsed: unknown = JSON.parse(block);
      const items: unknown[] = Array.isArray(parsed)
        ? parsed
        : typeof parsed === 'object' &&
            parsed !== null &&
            '@graph' in parsed &&
            Array.isArray((parsed as Record<string, unknown>)['@graph'])
          ? ((parsed as Record<string, unknown>)['@graph'] as unknown[])
          : [parsed];

      for (const item of items) {
        if (typeof item === 'object' && item !== null && '@type' in item) {
          const typeVal = (item as Record<string, unknown>)['@type'];
          if (typeVal === 'Recipe' || (Array.isArray(typeVal) && typeVal.includes('Recipe'))) {
            recipeLd = item as JsonLdRecipe;
            break;
          }
        }
      }
      if (recipeLd) break;
    } catch {
      // Ignorer les blocs JSON-LD invalides
    }
  }

  // 2. Extraire les champs
  if (recipeLd) {
    const rawTitle = recipeLd.name || 'Recette importée';
    // Nettoyer les suffixes commerciaux comme " : la meilleure recette", " - Marmiton"
    // Sans `\s*` en tête et sur un titre borné : le motif d'origine était quadratique en espaces.
    const title = rawTitle
      .trim()
      .slice(0, MAX_IMPORTED_TITLE_LENGTH)
      .replace(/:\s*la meilleure recette.*$/i, '')
      .replace(/-\s*Marmiton.*$/i, '')
      .replace(/-\s*750g.*$/i, '')
      .trim();

    const synopsis =
      recipeLd.description || `Délicieuse recette de ${title} importée avec soin sur RecetteFlix.`;

    const imageUrl = extractCleanImage(recipeLd.image);

    const prepTimeMinutes = parseIsoDurationToMinutes(recipeLd.prepTime) || 20;
    const cookTimeMinutes = parseIsoDurationToMinutes(recipeLd.cookTime) || 25;
    const totalTime = prepTimeMinutes + cookTimeMinutes;

    // Portions
    let servings = 4;
    if (recipeLd.recipeYield) {
      const yieldStr = Array.isArray(recipeLd.recipeYield)
        ? (recipeLd.recipeYield[0] ?? '')
        : String(recipeLd.recipeYield);
      const numMatch = /\d+/.exec(yieldStr);
      if (numMatch) {
        servings = parseInt(numMatch[0], 10);
      }
    }

    // Ingrédients
    const ingredients = (recipeLd.recipeIngredient ?? []).map((line) => parseIngredientLine(line));
    if (ingredients.length === 0) {
      ingredients.push({ name: 'Ingrédients selon la recette originale', amount: '1' });
    }

    // Étapes
    const steps: { order: number; title?: string; instruction: string; tip?: string }[] = [];
    if (Array.isArray(recipeLd.recipeInstructions)) {
      let order = 1;
      for (const inst of recipeLd.recipeInstructions) {
        let text = '';
        let stepTitle: string | undefined;

        if (typeof inst === 'string') {
          text = inst.trim();
        } else if (typeof inst === 'object' && inst !== null) {
          const rawText = 'text' in inst && typeof inst.text === 'string' ? inst.text : '';
          const rawName = 'name' in inst && typeof inst.name === 'string' ? inst.name : '';
          text = rawText.trim() || rawName.trim();
          if (rawName && rawText && rawName !== rawText) {
            stepTitle = rawName.trim();
          }
        }

        if (text.length > 0) {
          steps.push({
            order,
            title: stepTitle || `Étape ${order}`,
            instruction: text,
          });
          order++;
        }
      }
    }

    if (steps.length === 0) {
      steps.push({
        order: 1,
        title: 'Préparation',
        instruction: 'Suivez la préparation selon vos préférences et enfournez au moment voulu.',
      });
    }

    // Tags & Catégorie
    const rawKeywords =
      typeof recipeLd.keywords === 'string'
        ? recipeLd.keywords.split(',')
        : (recipeLd.keywords ?? []);
    const tags = rawKeywords
      .map((k) => k.trim())
      .filter((k) => k.length > 0 && k.length < 30)
      .slice(0, 5);

    if (!tags.includes('Importé')) {
      tags.unshift('Importé');
    }

    const category = inferCategory(title, tags, totalTime);
    const difficulty: RecipeDifficulty = totalTime > 60 ? 'Moyen' : 'Facile';

    return {
      title,
      synopsis,
      category,
      imageUrl,
      prepTimeMinutes,
      cookTimeMinutes,
      servings,
      difficulty,
      tags,
      ingredients,
      steps,
    };
  }

  // Fallback si pas de Schema.org JSON-LD : extraction basique OpenGraph
  const ogTitleMatch = /<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i.exec(html);
  const ogDescMatch = /<meta\s+property=["']og:description["']\s+content=["'](.*?)["']/i.exec(html);
  const ogImageMatch = /<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i.exec(html);

  const fallbackTitle = ogTitleMatch?.[1]?.trim() ?? 'Recette importée';
  const fallbackDesc = ogDescMatch?.[1]?.trim() ?? 'Recette ajoutée depuis le web.';
  const fallbackImage =
    ogImageMatch?.[1]?.trim() ??
    'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1200&q=80';

  return {
    title: fallbackTitle,
    synopsis: fallbackDesc,
    category: 'Tendances',
    imageUrl: fallbackImage,
    prepTimeMinutes: 20,
    cookTimeMinutes: 30,
    servings: 4,
    difficulty: 'Facile',
    tags: ['Importé', 'Web'],
    ingredients: [{ name: 'Ingrédients selon la recette originale', amount: '1' }],
    steps: [{ order: 1, title: 'Préparation', instruction: 'Consultez la recette source.' }],
  };
}
