# 029 — Aperçus de partage et plan du site

## Description

### Contexte

Parcours visiteur du 2026-12-12 : un lien `/recettes/:id` partagé (WhatsApp, Messenger, SMS) ou
lu par un moteur de recherche reçoit la page générique de l'application. Il n'y a pas de
`og:title`, pas d'image, pas de `canonical`, pas de données structurées `Recipe`, et le texte de
la recette est absent. Il n'y a pas non plus de `sitemap.xml`. Le bouton « Partager » produit
donc un lien sans aperçu.

### Critères d'acceptation

1. `GET /recettes/:id` d'une recette **publique** renvoie la page de l'application avec, dans
   `<head>` :
   - `<title>` « Titre | RecetteFlix » ;
   - `description` et `og:description` (le synopsis) ;
   - `og:title`, `og:type` = `article`, `og:url`, `og:image` (URL absolue), `og:site_name`,
     `og:locale` ;
   - `twitter:card` = `summary_large_image` ;
   - `<link rel="canonical">` ;
   - un JSON-LD `Recipe` : nom, description, image, durées ISO 8601, nombre de convives,
     ingrédients, étapes, catégorie, date.
2. Une recette privée, de groupe, masquée par la modération ou inexistante renvoie la page
   générique. Rien de son titre ne fuit, même quand le visiteur a un cookie de session : la
   lecture se fait toujours en anonyme.
3. Une API lente (au-delà de 2 s) ou en erreur ne bloque pas la page : la page générique est
   servie.
4. Tout texte injecté est échappé. Un titre contenant `"><script>` ou `</script>` ne sort ni de
   son attribut ni du bloc JSON-LD.
5. `GET /sitemap.xml` liste l'accueil, les pages légales et toutes les recettes publiques, page
   par page.
6. `robots.txt` annonce le plan du site.
7. L'accueil porte des balises `og:` génériques.

### Hors périmètre

- Réponse 404 pour une adresse inconnue de l'application : elle demande que le serveur connaisse
  la liste des routes Angular (tranche à part).
- Image d'aperçu propre au site (PNG) pour l'accueil.

## Plan technique

- `server/node/share-preview.ts` regroupe des fonctions pures :
  - `recipeHead(recipe, origin)` construit les balises ;
  - `withHead(html, head)` remplace `<title>`, `description` et les `og:`/`twitter:` génériques ;
  - `sitemapXml(origin, recipes)` produit le plan du site.
- `server/node/site.ts` :
  - pour `GET /recettes/:id`, une requête **sans cookie** à `GET /api/recipes/:id`, avec un délai
    de 2 s. La réponse est validée par `RecipeSchema` et doit avoir `visibility.kind === 'public'`
    (défense en profondeur : l'API décide déjà de la visibilité). Sinon, page générique ;
  - pour `GET /sitemap.xml`, les pages `GET /api/recipes` sont lues en anonyme en suivant
    `X-Next-Cursor`, dans la limite de 50 pages.
- Origine publique : `env.betterAuthUrl`, passée à `withStaticSite` en `publicOrigin`.
- `GET /robots.txt` est servi par le serveur et annonce `${publicOrigin}/sitemap.xml`. Le `robots.txt` géré par Cloudflare (signaux de contenu) passe devant : à vérifier après déploiement.
- `src/index.html` reçoit les balises `og:` génériques.

### Tests

- Unitaires sur `share-preview` : échappement, durées ISO, JSON-LD
  qui ne peut pas fermer son `<script>`.
- Intégration sur `site` (API simulée) :
  - recette publique : aperçu présent ;
  - 404, recette non publique, erreur ou API lente : page générique ;
  - aucun cookie transmis ;
  - plan du site sur deux pages.

### Retour arrière

Revert du commit. Aucune migration et aucun état persistant.
