// Construit la fonction Vercel comme le fait le déploiement, puis la charge telle qu'elle est
// déployée (`api/index.mjs` et son bundle) : un bundle qui ne se charge pas échoue ici.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

execFileSync('node', ['scripts/build-vercel-function.mjs'], { stdio: 'inherit' });

for (const name of ['DATABASE_URL', 'VERCEL', 'VERCEL_ENV', 'NODE_ENV']) delete process.env[name];
const { default: handler } = await import(pathToFileURL('api/index.mjs').href);
const { status } = await handler.fetch(new Request('https://recette.example/api?__path=health'));

if (status !== 200) {
  console.error(`Fonction Vercel : /api/health a répondu ${status}`);
  process.exit(1);
}
console.info('Fonction Vercel : bundle chargé en ESM, /api/health → 200');
