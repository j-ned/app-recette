import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

const ProductionBuildSchema = z.object({
  projects: z.object({
    'app-recette': z.object({
      architect: z.object({
        build: z.object({
          options: z.record(z.string(), z.unknown()),
          configurations: z.object({ production: z.record(z.string(), z.unknown()) }),
        }),
      }),
    }),
  }),
});

const { options, configurations } = ProductionBuildSchema.parse(
  JSON.parse(readFileSync(new URL('../../angular.json', import.meta.url), 'utf8')),
).projects['app-recette'].architect.build;
const production = configurations.production;

const mainImports = readFileSync(new URL('../../src/main.ts', import.meta.url), 'utf8')
  .split('\n')
  .filter((line) => line.startsWith('import '));

describe('build du front compatible avec script-src ’self’', () => {
  it('n’injecte aucun script intégré pour charger le CSS, sans renoncer aux autres optimisations', () => {
    expect(production['optimization']).toEqual({
      scripts: true,
      styles: { minify: true, removeSpecialComments: true, inlineCritical: false },
      fonts: true,
    });
  });

  // Zod lit `jitless` à la définition d'un schéma objet : un import en tête de main.ts ne suffit
  // pas, le bundler exécute les chunks partagés (qui définissent des schémas) avant le corps de main.
  it('désactive la compilation à la volée de Zod dans les polyfills, chargés avant l’application', () => {
    expect(options['polyfills']).toEqual(['src/zod-jitless.ts']);
    expect(mainImports.filter((line) => line.includes('zod-jitless'))).toEqual([]);
  });
});
