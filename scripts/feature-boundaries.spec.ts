import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../', import.meta.url));
const features = join(root, 'src/app/features');

const sourcesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourcesUnder(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });

// Imports statiques, ré-exports et imports dynamiques.
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;

const relativeImportsOf = (file: string): string[] =>
  Array.from(readFileSync(file, 'utf8').matchAll(SPECIFIER), (match) => match[1] ?? '')
    .filter((specifier) => specifier.startsWith('.'))
    .map((specifier) => relative(root, resolve(dirname(file), specifier)));

describe('Frontières entre features', () => {
  it('reconnaît chaque forme d’import relatif', () => {
    const sample = [
      "import { A } from '../messages/a';",
      "export { B } from './b';",
      "const c = () => import('../messages/c');",
      "import '../messages/d';",
      "import { E } from '@angular/core';",
    ].join('\n');

    expect(Array.from(sample.matchAll(SPECIFIER), (match) => match[1])).toEqual([
      '../messages/a',
      './b',
      '../messages/c',
      '../messages/d',
      '@angular/core',
    ]);
  });

  it('la feature des groupes n’importe rien de la messagerie : son chunk reste indépendant', () => {
    const messages = 'src/app/features/messages';

    const crossings = sourcesUnder(join(features, 'groups'))
      .filter((file) => !file.endsWith('.spec.ts'))
      .flatMap((file) =>
        relativeImportsOf(file)
          .filter((target) => target === messages || target.startsWith(`${messages}/`))
          .map((target) => `${relative(root, file)} → ${target}`),
      );

    expect(crossings).toEqual([]);
  });
});
