// `ng test` n'a pas d'option de découpage : la CI répartit elle-même les specs front entre plusieurs
// jobs. Toutes les specs sont listées puis distribuées (poids : taille du fichier), si bien qu'une
// spec ajoutée n'est jamais oubliée.
//   pnpm test:front:shard <index>/<nombre>   ex. 1/2
import { spawnSync } from 'node:child_process';
import { globSync, statSync } from 'node:fs';
import { relative } from 'node:path';
import { balanceShards } from './testing/server-shards.js';

const SOURCE_ROOT = 'src';
const match = /^(\d+)\/(\d+)$/.exec(process.argv[2] ?? '');
const index = Number(match?.[1]);
const count = Number(match?.[2]);
if (!match || index < 1 || index > count) {
  console.error('usage : pnpm test:front:shard <index>/<nombre>, ex. 1/2');
  process.exit(2);
}

const specs = globSync(`${SOURCE_ROOT}/**/*.{spec,test}.ts`).sort();
const mine = balanceShards(
  specs.map((path) => ({ path, weight: statSync(path).size })),
  count,
)[index - 1];
if (!mine?.length) {
  console.error(`shard ${String(index)}/${String(count)} vide`);
  process.exit(1);
}

console.info(
  `shard ${String(index)}/${String(count)} : ${String(mine.length)}/${String(specs.length)} specs`,
);
const includes = mine.flatMap((path) => ['--include', relative(SOURCE_ROOT, path)]);
const run = spawnSync('pnpm', ['exec', 'ng', 'test', '--no-watch', ...includes], {
  stdio: 'inherit',
});
process.exitCode = run.status ?? 1;
