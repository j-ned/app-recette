import { defineConfig } from 'vitest/config';

// Les specs Angular (src/) passent par `ng test` ; celles-ci tournent en Node pur.
export default defineConfig({
  test: {
    include: ['server/**/*.spec.ts', 'scripts/**/*.spec.ts'],
    environment: 'node',
    // Postgres réel (PGlite, WASM) migré depuis zéro par test : ~1,5 s seul, bien plus quand
    // plusieurs workers en démarrent en parallèle. Le défaut de 5 s rendrait la suite instable.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
