import { defineConfig } from 'vitest/config';

// Les specs Angular (src/) passent par `ng test` ; celles-ci tournent en Node pur.
export default defineConfig({
  test: {
    include: ['server/**/*.spec.ts'],
    environment: 'node',
  },
});
