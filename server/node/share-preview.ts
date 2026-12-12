import type { Recipe } from '../../src/app/core/models/recipe.model.js';

const SITE_NAME = 'RecetteFlix';
/** Pages publiques fixes de l'application, en plus des recettes. */
const STATIC_PAGES = ['/', '/cgu', '/confidentialite', '/mentions-legales'] as const;

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

/** Un JSON dans `<script>` ne doit jamais pouvoir écrire `</script>` ni `<!--`. */
const scriptSafeJson = (value: unknown): string =>
  JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

/** Durée ISO 8601 attendue par schema.org : 65 → « PT1H5M », 0 → « PT0M ». */
const isoDuration = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `PT${String(rest)}M`;
  return rest === 0 ? `PT${String(hours)}H` : `PT${String(hours)}H${String(rest)}M`;
};

export const recipeUrl = (origin: string, id: string): string =>
  `${origin}/recettes/${encodeURIComponent(id)}`;

const recipeJsonLd = (recipe: Recipe, url: string) => ({
  '@context': 'https://schema.org',
  '@type': 'Recipe',
  name: recipe.title,
  description: recipe.synopsis,
  image: [recipe.imageUrl],
  url,
  datePublished: recipe.createdAt,
  prepTime: isoDuration(recipe.prepTimeMinutes),
  cookTime: isoDuration(recipe.cookTimeMinutes),
  totalTime: isoDuration(recipe.prepTimeMinutes + recipe.cookTimeMinutes),
  recipeYield: String(recipe.servings),
  recipeCategory: recipe.category,
  recipeIngredient: recipe.ingredients.map((ing) => `${ing.amount} ${ing.name}`),
  recipeInstructions: recipe.steps.map((step) => ({
    '@type': 'HowToStep',
    ...(step.title ? { name: step.title } : {}),
    text: step.instruction,
  })),
});

/** Balises d'en-tête d'une recette publique : onglet, aperçus de partage et données structurées. */
export const recipeHead = (recipe: Recipe, origin: string): string => {
  const url = recipeUrl(origin, recipe.id);
  const meta = (attr: 'name' | 'property', key: string, value: string) =>
    `<meta ${attr}="${key}" content="${escapeHtml(value)}"/>`;
  return [
    `<title>${escapeHtml(recipe.title)} | ${SITE_NAME}</title>`,
    meta('name', 'description', recipe.synopsis),
    `<link rel="canonical" href="${escapeHtml(url)}"/>`,
    meta('property', 'og:type', 'article'),
    meta('property', 'og:site_name', SITE_NAME),
    meta('property', 'og:locale', 'fr_FR'),
    meta('property', 'og:title', recipe.title),
    meta('property', 'og:description', recipe.synopsis),
    meta('property', 'og:url', url),
    meta('property', 'og:image', recipe.imageUrl),
    meta('name', 'twitter:card', 'summary_large_image'),
    `<script type="application/ld+json">${scriptSafeJson(recipeJsonLd(recipe, url))}</script>`,
  ].join('');
};

const GENERIC_HEAD_TAGS = [
  /<title>[^<]*<\/title>/g,
  /<meta\s+name="description"[^>]*>/g,
  /<meta\s+(?:property|name)="(?:og|twitter):[^"]*"[^>]*>/g,
  /<link\s+rel="canonical"[^>]*>/g,
];

/** Remplace titre, description et balises de partage génériques de la page par `head`. */
export const withHead = (html: string, head: string): string => {
  const stripped = GENERIC_HEAD_TAGS.reduce((page, tag) => page.replace(tag, ''), html);
  // Fonction de remplacement : un `$` du titre ne doit pas être lu comme motif de remplacement.
  return stripped.replace('</head>', () => `${head}</head>`);
};

/** Plan du site : pages fixes, puis chaque recette publique avec sa date. */
export const sitemapXml = (
  origin: string,
  recipes: readonly Pick<Recipe, 'id' | 'createdAt'>[],
): string => {
  const entry = (loc: string, lastmod?: string) =>
    `<url><loc>${escapeHtml(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`;
  const pages = STATIC_PAGES.map((path) => entry(`${origin}${path}`));
  const recipeEntries = recipes.map((r) =>
    entry(recipeUrl(origin, r.id), r.createdAt.slice(0, 10)),
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...pages,
    ...recipeEntries,
    '</urlset>',
  ].join('\n');
};
