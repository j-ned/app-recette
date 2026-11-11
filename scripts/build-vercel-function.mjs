// Build de la fonction Vercel : l'API en quelques fichiers ESM au lieu d'un fichier par module.
// Sans bundle, Node lit à chaque démarrage à froid des centaines de fichiers de `node_modules`
// (drizzle-orm, better-auth) : environ 1,1 s de chargement mesuré, contre 0,2 s bundlé.
import { rmSync } from 'node:fs';
import { build } from 'esbuild';

const outdir = 'api/_bundle';
rmSync(outdir, { recursive: true, force: true });

await build({
  entryPoints: ['server/vercel/function.ts'],
  outdir,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  // Découpage obligatoire : better-auth importe certains de ses modules à la fois statiquement et
  // dynamiquement. En fichier unique, esbuild les initialise à la demande et l'adaptateur mémoire
  // est encore `undefined` quand la configuration sans base l'appelle.
  splitting: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  // Les dépendances CommonJS embarquées appellent `require`, absent d'un module ESM.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  logLevel: 'warning',
});
