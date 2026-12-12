/** Clé d'état d'historique posée par les cartes du catalogue qui mènent à une fiche. */
export const OPENED_FROM_CATALOGUE = 'ficheDepuisCatalogue';

export const FROM_CATALOGUE_STATE = { [OPENED_FROM_CATALOGUE]: true } as const;

/** Page d'arrivée d'une recette que le serveur ne rend pas (`?recette=<id>`). */
export const UNREACHED_RECIPE_PATH = '/recette-introuvable';
