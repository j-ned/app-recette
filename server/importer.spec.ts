import { describe, it, expect } from 'vitest';
import { ImportFailure, UnsafeUrlError } from './errors.js';
import {
  importRecipeFromUrl,
  inferCategory,
  parseIngredientLine,
  parseIsoDurationToMinutes,
  parseRecipeHtml,
} from './importer.js';

describe('Recipe Importer Utils', () => {
  it('devrait convertir les durées ISO 8601 en minutes', () => {
    expect(parseIsoDurationToMinutes('PT25M')).toBe(25);
    expect(parseIsoDurationToMinutes('PT1H')).toBe(60);
    expect(parseIsoDurationToMinutes('PT1H30M')).toBe(90);
    expect(parseIsoDurationToMinutes('P1DT2H')).toBe(26 * 60);
    expect(parseIsoDurationToMinutes('')).toBe(0);
  });

  it('devrait découper intelligemment les lignes d’ingrédients', () => {
    const res1 = parseIngredientLine('250 g de farine');
    expect(res1.amount).toBe('250 g');
    expect(res1.name).toBe('Farine');

    const res2 = parseIngredientLine("2 cuillères à soupe d'eau");
    expect(res2.amount).toBe('2 cuillères à soupe');
    expect(res2.name).toBe('Eau');

    const res3 = parseIngredientLine('140 g de beurre');
    expect(res3.amount).toBe('140 g');
    expect(res3.name).toBe('Beurre');

    const res4 = parseIngredientLine('3 poireaux');
    expect(res4.amount).toBe('3');
    expect(res4.name).toBe('Poireaux');
  });

  it.each([
    // Un mot qui commence comme une unité n'en est pas une.
    ["2 gousses d'ail", '2 gousses', 'Ail'],
    ['2 grosses carottes', '2', 'Grosses carottes'],
    ['2 clous de girofle', '2', 'Clous de girofle'],
    ['1 laitue', '1', 'Laitue'],
    ['3 lardons', '3', 'Lardons'],
    ['1 grand verre de lait', '1', 'Grand verre de lait'],
    // Unités, abrégées ou en toutes lettres.
    ["3 litres d'eau", '3 litres', 'Eau'],
    ['200 grammes de farine', '200 grammes', 'Farine'],
    ['15g parmesan', '15g', 'Parmesan'],
    ['1 l de lait', '1 l', 'Lait'],
    ['1 c à s farine', '1 c à s', 'Farine'],
    ["1 c. à s. d'huile végétale", '1 c. à s.', 'Huile végétale'],
    ['1 c. à soupe de miel', '1 c. à soupe', 'Miel'],
    ['1 kg de la meilleure farine', '1 kg', 'Meilleure farine'],
    // Fractions, écrites comme la mise à l'échelle des portions sait les lire.
    ['1/2 citron', '1/2', 'Citron'],
    ['½ c. à c. de cannelle', '1/2 c. à c.', 'Cannelle'],
    ['1 1/2 tasse de lait', '1,5 tasse', 'Lait'],
    ['1½ tasse de lait', '1,5 tasse', 'Lait'],
    ['1/0 citron', '1/0', 'Citron'],
    // Intervalles et équivalences entre parenthèses.
    ['2 à 3 carottes', '2 à 3', 'Carottes'],
    ['100-150 g de riz', '100-150 g', 'Riz'],
    ['105 g (3/4 tasse) de noisettes', '105 g (3/4 tasse)', 'Noisettes'],
    ['7,5 ml (1 1/2 c. à thé) de cannelle', '7,5 ml (1,5 c. à thé)', 'Cannelle'],
    // « (s) » s'accorde avec la quantité.
    ['5 pincée(s) Sel', '5 pincées', 'Sel'],
    ['1 Branche(s) de céleri', '1 Branche', 'Céleri'],
    ['3 Blanc(s) de poireau(x)', '3', 'Blancs de poireaux'],
    ['1 Citron(s)', '1', 'Citron'],
    ['400 g Champignon(s) de paris', '400 g', 'Champignons de paris'],
    ['1 cuil. à café de sel', '1 cuil. à café', 'Sel'],
    ['2 cuill. à soupe d’huile', '2 cuill. à soupe', 'Huile'],
    ['2 cuillères à soupe de miel', '2 cuillères à soupe', 'Miel'],
    ['2 pièce(s) Échalote', '2 pièces', 'Échalote'],
    ["1 c. à soupe d' extrait de vanille", '1 c. à soupe', 'Extrait de vanille'],
    // Chef Simon écrit kilos et grammes d'affilée.
    ['1 k 250 de butternut, poids épluché', '1,25 kg', 'Butternut, poids épluché'],
    ['1 kg 500 g de farine', '1,5 kg', 'Farine'],
    ['2 kg 050 de pommes', '2,05 kg', 'Pommes'],
    ['1 k de farine', '1 k', 'Farine'],
    ['1 kiwi', '1', 'Kiwi'],
    ['1 kg 2500 lentilles', '1 kg', '2500 lentilles'],
    ['Sel', '1', 'Sel'],
  ])('découpe « %s » en « %s » et « %s »', (line, amount, name) => {
    expect(parseIngredientLine(line)).toEqual({ amount, name });
  });

  it('devrait inférer la bonne catégorie RecetteFlix', () => {
    expect(inferCategory('Tarte aux poireaux et aux lardons')).toBe('Classiques & Terroir');
    expect(inferCategory('Moelleux au chocolat noir fondant')).toBe('Desserts & Douceurs');
    expect(inferCategory('Ramen tonkotsu japonais')).toBe('Saveurs du Monde');
    expect(inferCategory('Salade rapide express', [], 15)).toBe('Express (<20m)');
  });
});

describe('importRecipeFromUrl', () => {
  const jsonLdPage = `<html><head><script type="application/ld+json">${JSON.stringify({
    '@type': 'Recipe',
    name: 'Tarte aux poireaux',
    description: 'Une tarte fondante et rapide.',
    image: 'https://assets.afcdn.com/recipe/tarte.jpg',
    recipeIngredient: ['250 g de farine', '3 poireaux'],
    recipeInstructions: [{ '@type': 'HowToStep', text: 'Préchauffer le four.' }],
    prepTime: 'PT20M',
    cookTime: 'PT30M',
    recipeYield: '6 personnes',
  })}</script></head></html>`;

  it('extrait la recette du JSON-LD de la page récupérée', async () => {
    const recipe = await importRecipeFromUrl('https://www.marmiton.org/x', () =>
      Promise.resolve(jsonLdPage),
    );

    expect(recipe).toMatchObject({
      title: 'Tarte aux poireaux',
      prepTimeMinutes: 20,
      cookTimeMinutes: 30,
      servings: 6,
      ingredients: [
        { amount: '250 g', name: 'Farine' },
        { amount: '3', name: 'Poireaux' },
      ],
      steps: [{ order: 1, instruction: 'Préchauffer le four.' }],
    });
  });

  it('refuse par défaut une URL pointant vers le réseau interne', async () => {
    await expect(
      importRecipeFromUrl('http://169.254.169.254/latest/meta-data/'),
    ).rejects.toBeInstanceOf(UnsafeUrlError);
  });
});

describe('parseRecipeHtml face à une page hostile', () => {
  const pageNamed = (name: string) =>
    `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name })}</script>`;

  // Seule une borne de temps observe un blocage de la boucle d'événements ; la marge sépare
  // largement le linéaire (quelques ms) du quadratique d'origine (plusieurs secondes).
  const elapsedMs = (run: () => void): number => {
    const start = performance.now();
    run();
    return performance.now() - start;
  };

  it('ne se fige pas sur un titre fait de dizaines de milliers d’espaces', () => {
    const page = pageNamed(`${' '.repeat(40_000)}x`);

    expect(elapsedMs(() => parseRecipeHtml(page))).toBeLessThan(500);
  });

  it('ne se fige pas sur des balises ld+json jamais refermées', () => {
    const page = '<script type="application/ld+json">'.repeat(25_000);

    expect(
      elapsedMs(() => {
        expect(() => parseRecipeHtml(page)).toThrow(ImportFailure);
      }),
    ).toBeLessThan(500);
  });

  it('ne se fige pas sur des balises script jamais terminées', () => {
    const page = '<script type="application/ld+json" '.repeat(50_000);

    expect(
      elapsedMs(() => {
        expect(() => parseRecipeHtml(page)).toThrow(ImportFailure);
      }),
    ).toBeLessThan(500);
  });

  it('ne se fige pas sur une quantité faite de centaines de milliers de chiffres', () => {
    const line = `${'1'.repeat(300_000)} g de sel`;

    expect(elapsedMs(() => parseIngredientLine(line))).toBeLessThan(500);
  });

  it('borne le titre importé à 300 caractères', () => {
    const { title } = parseRecipeHtml(pageNamed('a'.repeat(5_000)));

    expect(title).toHaveLength(300);
  });

  it('retire encore le suffixe commercial du titre', () => {
    expect(parseRecipeHtml(pageNamed('Tarte tatin - Marmiton')).title).toBe('Tarte tatin');
    expect(parseRecipeHtml(pageNamed('Tarte tatin : la meilleure recette')).title).toBe(
      'Tarte tatin',
    );
  });

  it('lit le bloc ld+json valide qui suit un bloc invalide', () => {
    const page = `<script type="application/ld+json">{pas du json</script>${pageNamed('Gratin')}`;

    expect(parseRecipeHtml(page).title).toBe('Gratin');
  });
});

describe('parseRecipeHtml selon la façon dont le site range sa recette', () => {
  const recipeNode = { '@type': 'Recipe', name: 'Gratin', recipeIngredient: ['3 poireaux'] };
  const script = (data: unknown, attributes = 'type="application/ld+json"') =>
    `<script ${attributes}>${JSON.stringify(data)}</script>`;

  it.each([
    ['un attribut avant le type', script(recipeNode, 'data-x="y" type="application/ld+json"')],
    ['un attribut après le type', script(recipeNode, 'type="application/ld+json" id="recette"')],
    ['un type sans guillemets', script(recipeNode, 'type=application/ld+json')],
    ['un @graph', script({ '@graph': [{ '@type': 'WebSite' }, recipeNode] })],
    [
      'un @graph à côté de la recette',
      script({ ...recipeNode, '@graph': [{ '@type': 'WebSite' }] }),
    ],
    ['une page dont elle est le sujet', script({ '@type': 'WebPage', mainEntity: recipeNode })],
  ])('lit la recette rangée avec %s', (_shape, page) => {
    expect(parseRecipeHtml(page)).toMatchObject({
      title: 'Gratin',
      ingredients: [{ amount: '3', name: 'Poireaux' }],
    });
  });

  it.each([
    ['sans donnée structurée', '<meta property="og:title" content="Quiche — Wikipédia">'],
    ['qui décrit autre chose', script({ '@type': 'Article', name: 'Histoire de la quiche' })],
  ])('refuse une page %s au lieu d’inventer une recette', (_shape, page) => {
    expect(() => parseRecipeHtml(page)).toThrow(
      new ImportFailure('Aucune recette trouvée sur cette page'),
    );
  });

  it('lit dans l’ordre les étapes rangées par sections', () => {
    const { steps } = parseRecipeHtml(
      script({
        ...recipeNode,
        recipeInstructions: [
          {
            '@type': 'HowToSection',
            name: 'Pâte',
            itemListElement: [
              { '@type': 'HowToStep', text: 'Mélanger.' },
              { '@type': 'HowToStep', text: 'Pétrir.' },
            ],
          },
          { '@type': 'HowToSection', name: 'Cuisson', itemListElement: [{ text: 'Cuire.' }] },
        ],
      }),
    );

    expect(steps.map(({ order, instruction }) => [order, instruction])).toEqual([
      [1, 'Mélanger.'],
      [2, 'Pétrir.'],
      [3, 'Cuire.'],
    ]);
  });

  it.each([
    ['une recette sans cuisson', { prepTime: 'PT10M', cookTime: 'PT0S' }, 10, 0],
    ['une recette sans préparation', { prepTime: 'PT0M', cookTime: 'PT45M' }, 0, 45],
    ['deux durées nulles, donc non renseignées', { prepTime: 'PT0M', cookTime: 'PT0M' }, 20, 25],
    ['des durées absentes', {}, 20, 25],
    ['des durées illisibles', { prepTime: '10 minutes', cookTime: '' }, 20, 25],
  ])('lit les durées de %s', (_case, times, prepTimeMinutes, cookTimeMinutes) => {
    expect(parseRecipeHtml(script({ ...recipeNode, ...times }))).toMatchObject({
      prepTimeMinutes,
      cookTimeMinutes,
    });
  });
});

describe('parseRecipeHtml face à un JSON-LD mal typé', () => {
  const pageWith = (fields: Record<string, unknown>) =>
    `<script type="application/ld+json">${JSON.stringify({
      '@type': 'Recipe',
      name: 'Gratin',
      ...fields,
    })}</script>`;

  it('garde le titre par défaut quand le nom n’est pas un texte', () => {
    expect(parseRecipeHtml(pageWith({ name: { '@value': 'Gratin' } })).title).toBe(
      'Recette importée',
    );
  });

  it('garde le synopsis par défaut quand la description n’est pas un texte', () => {
    expect(parseRecipeHtml(pageWith({ description: { '@value': 'Fondant' } })).synopsis).toBe(
      'Délicieuse recette de Gratin importée avec soin sur RecetteFlix.',
    );
  });

  it('ne retient que les mots-clés textuels', () => {
    expect(parseRecipeHtml(pageWith({ keywords: [42, ' Rapide ', null, 'Four'] })).tags).toEqual([
      'Importé',
      'Rapide',
      'Four',
    ]);
  });

  it('ignore des mots-clés qui ne sont ni un texte ni une liste', () => {
    expect(parseRecipeHtml(pageWith({ keywords: { a: 1 } })).tags).toEqual(['Importé']);
  });

  it('ne retient que les lignes d’ingrédients textuelles', () => {
    const { ingredients } = parseRecipeHtml(
      pageWith({ recipeIngredient: ['3 poireaux', 12, { name: 'sel' }, '250 g de farine'] }),
    );

    expect(ingredients).toEqual([
      { amount: '3', name: 'Poireaux' },
      { amount: '250 g', name: 'Farine' },
    ]);
  });

  it('décode les entités HTML que le site laisse dans ses données', () => {
    const recipe = parseRecipeHtml(
      pageWith({
        name: 'Cr&ecirc;pes d&rsquo;Herv&eacute; &amp; C&#233;line',
        description: 'Un b&#x153;uf &laquo;&nbsp;maison&nbsp;&raquo;&hellip;',
        recipeIngredient: ['&frac12; citron', '2 &OElig;ufs'],
        recipeInstructions: [{ '@type': 'HowToStep', text: 'Cuire &agrave; 180&deg;C.' }],
      }),
    );

    expect(recipe).toMatchObject({
      title: 'Crêpes d’Hervé & Céline',
      synopsis: 'Un bœuf «\u00a0maison\u00a0»…',
      ingredients: [
        { amount: '1/2', name: 'Citron' },
        { amount: '2', name: 'Œufs' },
      ],
      steps: [{ instruction: 'Cuire à 180°C.' }],
    });
  });

  it.each([
    ['Sm&oslash;rrebr&oslash;d &aring; la danoise', 'Smørrebrød å la danoise'],
    ['4 &rarr; 6 parts &star; &check;', '4 → 6 parts ☆ ✓'],
    ['&frac13; de p&#226;te &#x1F967;', '⅓ de pâte 🥧'],
    ['Cuire.&#10;Servir', 'Cuire.\nServir'],
    // Codes de Windows-1252, que les navigateurs lisent ainsi.
    ['P&#226;te d&#146;amande', 'Pâte d’amande'],
  ])('décode aussi les entités rares de « %s »', (written, read) => {
    expect(parseRecipeHtml(pageWith({ name: written })).title).toBe(read);
  });

  it('ne touche pas aux paramètres d’une adresse d’image', () => {
    const image = 'https://images.example.org/a.jpg?w=1&copy=2&not=3';

    expect(parseRecipeHtml(pageWith({ image })).imageUrl).toBe(image);
  });

  it.each(['&inconnue;', '&#0;', '&#xD800;', '&#9999999;', 'Sel & poivre', '&amp;lt;'])(
    'ne devine pas « %s »',
    (written) => {
      const kept = written === '&amp;lt;' ? '&lt;' : written;

      expect(parseRecipeHtml(pageWith({ name: written })).title).toBe(kept);
    },
  );

  it('n’invente ni ingrédient ni étape quand le site n’en fournit pas', () => {
    expect(parseRecipeHtml(pageWith({}))).toMatchObject({ ingredients: [], steps: [] });
  });

  it('tient pour absente une liste d’ingrédients qui est un texte seul', () => {
    expect(parseRecipeHtml(pageWith({ recipeIngredient: '3 poireaux' })).ingredients).toEqual([]);
  });

  it.each([
    ['un objet', { '@type': 'QuantitativeValue', value: 6 }, 4],
    ['une liste sans texte ni nombre', [{ value: 6 }], 4],
    ['une liste commençant par un nombre', [8, '8 parts'], 8],
    ['un nombre', 6, 6],
    ['zéro', 0, 4],
  ])('lit les portions données par %s', (_shape, recipeYield, servings) => {
    expect(parseRecipeHtml(pageWith({ recipeYield })).servings).toBe(servings);
  });

  it('garde l’image par défaut quand l’image n’a aucune adresse lisible', () => {
    expect(parseRecipeHtml(pageWith({ image: [{ width: 800 }] })).imageUrl).toContain(
      'images.unsplash.com',
    );
  });

  it('garde les autres champs quand un seul est mal typé', () => {
    const recipe = parseRecipeHtml(
      pageWith({ name: 12, description: 'Fondant.', prepTime: 'PT10M', cookTime: 45 }),
    );

    expect(recipe).toMatchObject({
      title: 'Recette importée',
      synopsis: 'Fondant.',
      prepTimeMinutes: 10,
      cookTimeMinutes: 25,
    });
  });
});

describe('inferCategory — ordre des règles', () => {
  it.each([
    ['Tofu sauté aux légumes', [], 30, 'Végétarien'],
    ['Poulet rôti', [], 60, 'Tendances'],
    ['Tarte au chocolat', [], 60, 'Desserts & Douceurs'],
    ['Curry express', [], 15, 'Saveurs du Monde'],
    ['Salade composée', [], 10, 'Végétarien'],
    ['Quiche lorraine', [], 20, 'Express (<20m)'],
    ['Quiche lorraine', [], 21, 'Classiques & Terroir'],
    ['Poulet', ['Mijoté'], 90, 'Classiques & Terroir'],
  ] as const)('classe « %s » %j en %i min dans %s', (title, keywords, totalTime, category) => {
    expect(inferCategory(title, [...keywords], totalTime)).toBe(category);
  });
});
