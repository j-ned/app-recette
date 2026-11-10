import type { core } from 'zod';

declare global {
  var __zod_globalConfig: core.$ZodConfig | undefined;
}

// Zod 4 compile ses validateurs d'objet avec `new Function`, que `script-src 'self'` interdit
// (pas de 'unsafe-eval'), et lit `jitless` dès la définition d'un schéma. Chargé en polyfill
// (angular.json), donc avant tout chunk de l'application ; Zod n'y est pas importé pour ne pas
// en embarquer une seconde copie : on remplit l'objet de configuration que toutes ses copies
// partagent sur globalThis.
Object.assign((globalThis.__zod_globalConfig ??= {}), { jitless: true });
