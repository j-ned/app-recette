import { describe, expect, it } from 'vitest';
import { balanceShards, weightsOf } from './testing/server-shards.js';

const load = (shard: readonly string[], weights: Readonly<Record<string, number>>): number =>
  shard.reduce((sum, path) => sum + (weights[path] ?? 0), 0);

// Durées (s) des plus gros fichiers de la CI du 2026-12-04, plus une traîne de petits fichiers.
const CI_LIKE: Readonly<Record<string, number>> = {
  'server/db/migrations.spec.ts': 143,
  'server/recipes/recipe-copy-routes.spec.ts': 41,
  'server/groups/group-routes.spec.ts': 37,
  'server/messages/message-routes.spec.ts': 33,
  'server/messages/inbox-routes.spec.ts': 32,
  'server/auth/auth-routes.spec.ts': 28,
  'server/account/account-deletion.spec.ts': 28,
  'server/auth/auth-double-authentification-connexion.spec.ts': 26,
  ...Object.fromEntries(
    Array.from({ length: 40 }, (_, i) => [`server/petit-${String(i)}.spec.ts`, 5]),
  ),
};

const asWeighted = (weights: Readonly<Record<string, number>>) =>
  Object.entries(weights).map(([path, weight]) => ({ path, weight }));

describe('balanceShards', () => {
  it('place chaque fichier dans exactement un shard', () => {
    const shards = balanceShards(asWeighted(CI_LIKE), 3);

    expect(shards).toHaveLength(3);
    expect([...shards.flat()].sort()).toEqual(Object.keys(CI_LIKE).sort());
  });

  it('équilibre la charge à un petit fichier près, le plus gros fichier compris', () => {
    const shards = balanceShards(asWeighted(CI_LIKE), 3);
    const loads = shards.map((shard) => load(shard, CI_LIKE));

    // 568 s au total : l’idéal est 189,3 s par shard ; un petit fichier pèse 5 s.
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(5);
  });

  it('rend le même découpage quel que soit l’ordre d’entrée, pour que les shards ne se recouvrent pas', () => {
    const files = asWeighted(CI_LIKE);

    expect(balanceShards([...files].reverse(), 3)).toEqual(balanceShards(files, 3));
  });

  it('départage les poids égaux par chemin, pour un découpage stable d’une machine à l’autre', () => {
    const shards = balanceShards(
      [
        { path: 'b.spec.ts', weight: 1 },
        { path: 'a.spec.ts', weight: 1 },
      ],
      2,
    );

    expect(shards).toEqual([['a.spec.ts'], ['b.spec.ts']]);
  });

  it('laisse vides les shards en trop quand il y a moins de fichiers que de shards', () => {
    expect(balanceShards([{ path: 'seul.spec.ts', weight: 3 }], 3)).toEqual([
      ['seul.spec.ts'],
      [],
      [],
    ]);
  });
});

describe('weightsOf', () => {
  it('garde la durée mesurée d’un fichier connu', () => {
    const weights = weightsOf(['a.spec.ts'], { 'a.spec.ts': 1200 }, () => 999);

    expect(weights).toEqual([{ path: 'a.spec.ts', weight: 1200 }]);
  });

  it('estime un fichier jamais mesuré d’après sa taille, au rythme moyen des fichiers mesurés', () => {
    const sizes: Readonly<Record<string, number>> = {
      'a.spec.ts': 1000,
      'b.spec.ts': 3000,
      'nouveau.spec.ts': 2000,
    };

    const weights = weightsOf(
      ['a.spec.ts', 'b.spec.ts', 'nouveau.spec.ts'],
      { 'a.spec.ts': 500, 'b.spec.ts': 3500 },
      (path) => sizes[path] ?? 0,
    );

    // 4000 ms pour 4000 octets mesurés : 1 ms par octet.
    expect(weights).toContainEqual({ path: 'nouveau.spec.ts', weight: 2000 });
  });

  it('se rabat sur la taille seule quand aucun fichier n’a de durée mesurée', () => {
    const weights = weightsOf(['a.spec.ts'], {}, () => 700);

    expect(weights).toEqual([{ path: 'a.spec.ts', weight: 700 }]);
  });
});
