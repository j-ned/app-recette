/**
 * `recipe-unavailable` : le serveur refuse la recette citée ; `read-only` : plus aucun groupe
 * partagé, la conversation ne s'écrit plus ; `failed` : brouillon à garder.
 */
export type SendOutcome = 'sent' | 'recipe-unavailable' | 'read-only' | 'failed';
