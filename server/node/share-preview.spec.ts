// @vitest-environment jsdom
// Lecture du HTML produit avec le parseur d’un navigateur, comme un robot d’aperçu.
import { describe, expect, it } from 'vitest';
import { aRecipeView as aRecipe } from '../testing/recipe-builder.js';
import { recipeHead, sitemapXml, withHead } from './share-preview.js';

const ORIGIN = 'https://recetteflix.example';

const tartiflette = aRecipe({
  id: '43563e87-a8d4-4b09-966d-faa36ba25b5f',
  title: 'Tartiflette',
  synopsis: 'Pommes de terre, lardons et reblochon.',
  imageUrl: 'https://images.example.com/tartiflette.jpg',
  category: 'Classiques & Terroir',
  prepTimeMinutes: 20,
  cookTimeMinutes: 45,
  servings: 4,
  ingredients: [
    { name: 'Reblochon', amount: '1' },
    { name: 'Lardons', amount: '200 g' },
  ],
  steps: [
    { order: 1, title: 'Cuire', instruction: 'Cuire les pommes de terre.' },
    { order: 2, instruction: 'Gratiner 25 min.' },
  ],
  createdAt: '2026-11-07T10:00:00.000Z',
});

/** Lit le document comme le ferait un robot d'aperçu, sans dépendre de la mise en forme. */
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const metaContent = (doc: Document, key: string) =>
  doc.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.getAttribute('content') ??
  null;
const jsonLd = (doc: Document): unknown =>
  JSON.parse(doc.querySelector('script[type="application/ld+json"]')?.textContent ?? 'null');

const GENERIC = `<!doctype html><html lang="fr"><head><meta charset="utf-8"/><title>RecetteFlix | Générique</title><meta name="description" content="Générique"/><meta property="og:title" content="RecetteFlix"/><meta property="og:type" content="website"/><meta name="twitter:card" content="summary"/></head><body><app-root></app-root></body></html>`;

const pageOf = (recipe = tartiflette) => parse(withHead(GENERIC, recipeHead(recipe, ORIGIN)));

describe('aperçu de partage d’une recette', () => {
  it('titre l’onglet et l’aperçu par la recette', () => {
    const doc = pageOf();

    expect(doc.title).toBe('Tartiflette | RecetteFlix');
    expect(metaContent(doc, 'og:title')).toBe('Tartiflette');
    expect(doc.querySelectorAll('title')).toHaveLength(1);
  });

  it('décrit la recette par son synopsis, une seule fois', () => {
    const doc = pageOf();

    expect(metaContent(doc, 'description')).toBe('Pommes de terre, lardons et reblochon.');
    expect(metaContent(doc, 'og:description')).toBe('Pommes de terre, lardons et reblochon.');
    expect(doc.querySelectorAll('meta[name="description"]')).toHaveLength(1);
  });

  it('remplace les balises génériques de partage par celles de la recette', () => {
    const doc = pageOf();

    expect(doc.querySelectorAll('meta[property="og:title"]')).toHaveLength(1);
    expect(metaContent(doc, 'og:type')).toBe('article');
    expect(metaContent(doc, 'twitter:card')).toBe('summary_large_image');
    expect(metaContent(doc, 'og:site_name')).toBe('RecetteFlix');
    expect(metaContent(doc, 'og:locale')).toBe('fr_FR');
  });

  it('donne l’adresse canonique et l’image de la recette', () => {
    const doc = pageOf();
    const url = `${ORIGIN}/recettes/43563e87-a8d4-4b09-966d-faa36ba25b5f`;

    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(url);
    expect(metaContent(doc, 'og:url')).toBe(url);
    expect(metaContent(doc, 'og:image')).toBe('https://images.example.com/tartiflette.jpg');
  });

  it('décrit la recette en données structurées schema.org', () => {
    expect(jsonLd(pageOf())).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name: 'Tartiflette',
      description: 'Pommes de terre, lardons et reblochon.',
      image: ['https://images.example.com/tartiflette.jpg'],
      url: `${ORIGIN}/recettes/43563e87-a8d4-4b09-966d-faa36ba25b5f`,
      datePublished: '2026-11-07T10:00:00.000Z',
      prepTime: 'PT20M',
      cookTime: 'PT45M',
      totalTime: 'PT1H5M',
      recipeYield: '4',
      recipeCategory: 'Classiques & Terroir',
      recipeIngredient: ['1 Reblochon', '200 g Lardons'],
      recipeInstructions: [
        { '@type': 'HowToStep', name: 'Cuire', text: 'Cuire les pommes de terre.' },
        { '@type': 'HowToStep', text: 'Gratiner 25 min.' },
      ],
    });
  });

  it('écrit une durée nulle PT0M et une heure ronde sans minutes', () => {
    const ld = jsonLd(pageOf(aRecipe({ ...tartiflette, prepTimeMinutes: 0, cookTimeMinutes: 60 })));

    expect(ld).toMatchObject({ prepTime: 'PT0M', cookTime: 'PT1H', totalTime: 'PT1H' });
  });

  it('garde un titre hostile dans son attribut et hors de tout script', () => {
    const hostile = '"><script>alert(1)</script><x a="';
    const doc = pageOf(aRecipe({ ...tartiflette, title: hostile, synopsis: '</script><b>gras' }));

    expect(doc.querySelectorAll('script')).toHaveLength(1);
    expect(doc.querySelector('b')).toBeNull();
    expect(metaContent(doc, 'og:title')).toBe(hostile);
    expect(jsonLd(doc)).toMatchObject({ name: hostile, description: '</script><b>gras' });
  });

  it('laisse la page générique intacte hors des balises remplacées', () => {
    const doc = pageOf();

    expect(doc.documentElement.lang).toBe('fr');
    expect(doc.querySelector('app-root')).not.toBeNull();
    expect(doc.querySelector('meta[charset]')).not.toBeNull();
  });
});

describe('plan du site', () => {
  it('liste l’accueil, les pages légales et chaque recette publique', () => {
    const xml = sitemapXml(ORIGIN, [
      { id: 'r-1', createdAt: '2026-11-07T10:00:00.000Z' },
      { id: 'r&2', createdAt: '2026-12-01T08:30:00.000Z' },
    ]);
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const urls = [...doc.getElementsByTagName('url')].map((url) => ({
      loc: url.getElementsByTagName('loc')[0]?.textContent,
      lastmod: url.getElementsByTagName('lastmod')[0]?.textContent ?? null,
    }));

    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(doc.documentElement.getAttribute('xmlns')).toBe(
      'http://www.sitemaps.org/schemas/sitemap/0.9',
    );
    expect(urls).toEqual([
      { loc: `${ORIGIN}/`, lastmod: null },
      { loc: `${ORIGIN}/cgu`, lastmod: null },
      { loc: `${ORIGIN}/confidentialite`, lastmod: null },
      { loc: `${ORIGIN}/mentions-legales`, lastmod: null },
      { loc: `${ORIGIN}/recettes/r-1`, lastmod: '2026-11-07' },
      { loc: `${ORIGIN}/recettes/r%262`, lastmod: '2026-12-01' },
    ]);
  });
});
