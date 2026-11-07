// Reproduit le chargement d'une fonction Vercel : chaque fichier est transpilé seul (aucun
// bundling), puis chargé en ESM par Node. Un import relatif sans extension y échoue.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const outDir = '.vercel-check';
rmSync(outDir, { recursive: true, force: true });
execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.vercel-check.json'], { stdio: 'inherit' });

for (const name of ['DATABASE_URL', 'VERCEL', 'VERCEL_ENV', 'NODE_ENV']) delete process.env[name];
let status;
try {
  const { default: handler } = await import(pathToFileURL(`${outDir}/api/index.js`).href);
  status = (await handler.fetch(new Request('https://recette.example/api?__path=health'))).status;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}

if (status !== 200) {
  console.error(`Fonction Vercel : /api/health a répondu ${status}`);
  process.exit(1);
}
console.info('Fonction Vercel : chargée en ESM, /api/health → 200');
