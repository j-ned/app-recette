// Construit le serveur comme l'image Docker, le démarre tel quel (sans base, store mémoire) et
// interroge /api/health : un bundle qui ne se charge pas ou ne répond pas échoue ici.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';

execFileSync('node', ['scripts/build-server.mjs'], { stdio: 'inherit' });

const probe = createServer().listen(0);
await once(probe, 'listening');
const address = probe.address();
if (address === null || typeof address === 'string') throw new Error('port libre introuvable');
const port = address.port;
probe.close();

const env = { PATH: process.env['PATH'] ?? '', NODE_ENV: 'development', PORT: String(port) };
const child = spawn('node', ['dist/server/index.mjs'], {
  env,
  stdio: ['ignore', 'inherit', 'inherit'],
});

const deadline = Date.now() + 15_000;
let status = 0;
try {
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`serveur arrêté (code ${child.exitCode})`);
    status = await fetch(`http://127.0.0.1:${port}/api/health`).then(
      (res) => res.status,
      (error) => {
        if (error instanceof TypeError) return 0;
        throw error;
      },
    );
    if (status !== 0) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
} finally {
  child.kill('SIGTERM');
}

if (status !== 200) {
  console.error(`Serveur : /api/health a répondu ${status || 'rien'}`);
  process.exit(1);
}
console.info('Serveur : bundle chargé en ESM, /api/health → 200');

// Le processus d'import construit, lancé comme le fait `server/import/isolated-import.ts` (sans
// environnement, lecture limitée à son dossier) : il se charge, résout un nom et applique le garde
// anti-SSRF, sans réseau externe (`localhost` est une adresse interne, donc refusée).
const reply = execFileSync(
  'node',
  ['--permission', '--allow-fs-read=dist/server', 'dist/server/import-worker.mjs'],
  { env: {}, input: JSON.stringify({ url: 'http://localhost/recette' }), encoding: 'utf8' },
);
const expected = '{"outcome":"refused","message":"Adresse de destination non autorisée"}';
if (reply !== expected) {
  console.error(`Processus d'import : réponse inattendue ${reply}`);
  process.exit(1);
}
console.info("Processus d'import : chargé sous permissions, adresse interne refusée");
