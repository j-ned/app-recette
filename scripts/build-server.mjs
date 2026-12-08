// Build du serveur de production : l'API, le site et les commandes d'exploitation en quelques
// fichiers ESM. L'image Docker n'embarque ainsi ni `node_modules` ni TypeScript.
import { rmSync } from 'node:fs';
import { build } from 'esbuild';

const outdir = 'dist/server';
rmSync(outdir, { recursive: true, force: true });

await build({
  entryPoints: {
    index: 'server/index.ts',
    'import-worker': 'server/import-worker.ts',
    migrate: 'server/db/migrate.ts',
    seed: 'server/db/seed.ts',
    'set-role': 'server/db/set-role.ts',
    'purge-expired-messages': 'scripts/purge-expired-messages.mts',
    'purge-rate-limits': 'scripts/purge-rate-limits.mts',
    'purge-expired-rows': 'scripts/purge-expired-rows.mts',
  },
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
  // Liaison native optionnelle de `pg`, jamais activée ici : `require` paresseux, non installé.
  external: ['pg-native'],
  // Les dépendances CommonJS embarquées appellent `require`, absent d'un module ESM.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  logLevel: 'warning',
});
