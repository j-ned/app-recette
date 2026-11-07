export const LEGACY_CUSTOM_RECIPES_KEY = 'recetteflix_custom_recipes_v1';

export const browserStorageSnapshot = (): string =>
  JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]);
