# ADR-0021 — Photo d'une recette masquée : retenue à la route de diffusion, cache CDN borné et étiqueté

- Statut : proposé (spec 016)
- Date : 2026-11-19

## Context

Les photos hébergées sont servies par l'application (`GET /photos/:folder/:file`, réécriture
Vercel vers la fonction, bucket R2 privé, spec 008) avec
`Cache-Control: public, max-age=31536000, s-maxage=31536000, immutable` : une clé définitive
n'est jamais réécrite (ADR-0010, ADR-0011). La route ne contrôle aucun accès. Le masquage par la
modération (ADR-0017) retire la recette des lectures publiques, mais sa photo reste servie à qui
connaît l'adresse, par la fonction comme par le CDN, pendant un an (revue de la spec 004 bis).

Faits vérifiés (documentation Vercel, 2026-11) :

- la clé de cache du CDN contient l'URL du déploiement : chaque déploiement repart d'un cache
  vide ;
- `Vercel-CDN-Cache-Control` pilote le seul cache Vercel, est retiré de la réponse, et laisse
  `Cache-Control` transmis tel quel au navigateur ; `private` n'est jamais mis en cache partagé ;
- `Vercel-Cache-Tag` étiquette une réponse de fonction ; une étiquette se purge depuis le tableau
  de bord, la CLI (`vercel cache dangerously-delete --tag`) ou `@vercel/functions`
  (`dangerouslyDeleteByTag`). L'invalidation simple (`invalidateByTag`) sert encore une fois le
  contenu périmé ;
- rien ne purge le cache d'un navigateur.

Une adresse hébergée ne s'attache qu'une fois (réclamation atomique, ADR-0011) ; la copie d'une
recette (spec 014) duplique l'objet, sauf le chemin `kept` (photo non possédée par le copiste),
qui garde la même adresse.

## Decision

1. **Retenue à la route** : pour une clé `recipes/…`, la route cherche les recettes **masquées**
   dont `image_url` est cette adresse (`RecipeStore.hiddenWithPhoto`, au plus 10, index partiel
   `recipes_hidden_at_idx`). Aucune : diffusion publique. Au moins une : la photo n'est servie
   qu'à un lecteur qui peut lire l'une d'elles par `getById(id, readScopeOf(viewer))` — la règle
   d'ADR-0017, sans seconde traduction (auteur, administration) — avec
   `Cache-Control: private, no-store` ; tout autre lecteur reçoit la 404 des photos inconnues,
   même corps, `private, no-store`, sans lecture R2. La retenue l'emporte si une recette visible
   partage l'adresse. Les avatars ne sont pas concernés.
2. **Cache partagé borné** : réponse publique en
   `Cache-Control: public, max-age=31536000, immutable` (navigateur, inchangé) et
   `Vercel-CDN-Cache-Control: max-age=3600` (CDN : une heure). Une photo masquée cesse d'être
   servie à un nouveau demandeur au plus une heure après le masquage, ou au prochain déploiement.
3. **Étiquette par photo** : `Vercel-Cache-Tag: photo-<uuid>` sur la réponse publique, pour une
   éviction immédiate et manuelle (tableau de bord ou CLI) quand une recette est masquée pour sa
   photo.
4. Rétablir la recette n'exige rien : la réponse retenue n'est jamais en cache partagé.

## Consequences

- Coût : au plus une invocation de fonction, une requête SQL et une lecture R2 par photo, par
  région de CDN et par heure de consultation, au lieu d'une par an.
- Une photo déjà affichée reste dans le cache des navigateurs qui l'ont vue : irréductible.
- La copie d'une recette garde sa propre photo : masquer l'original ne retient pas la copie, et
  inversement (le masquage est par recette).
- Les photos de recettes de groupe et privées restent servies sans contrôle (risque accepté par
  ADR-0019) ; le même mécanisme pourrait les retenir, au prix d'aucun cache partagé pour elles.
- **Retour arrière** : code seul, aucune donnée ni migration.

## Alternatives considered

- **Déplacer ou renommer l'objet R2 au masquage** (copie vers une nouvelle clé, mise à jour de
  `image_url`, suppression de l'ancienne) : n'évince pas le CDN (l'ancienne réponse reste en
  cache un an sur le déploiement courant), écrit dans R2 et en base hors transaction à chaque
  masquage, et l'adresse change pour l'auteur. Rejeté.
- **Changer la base publique des photos** : invalide toutes les photos à la fois et fait passer
  les anciennes adresses pour externes (ADR-0011). Rejeté.
- **Purge automatique par `@vercel/functions`** (`dangerouslyDeleteByTag` au masquage) :
  nouvelle dépendance, contexte de requête Vercel à vérifier dans le bundle de la fonction,
  limite de débit de purge ; rendue possible plus tard par l'étiquette de la décision 3. Reporté.
- **Contrôle d'accès sans cache partagé pour toutes les photos** : session lue et R2 sollicité à
  chaque affichage de chaque photo. Rejeté pour un risque limité aux recettes masquées.
- **`s-maxage` court sans `Vercel-CDN-Cache-Control`** : Vercel retire `s-maxage` mais
  appliquerait la même durée aux caches intermédiaires ; le navigateur garde de toute façon son
  `max-age`. Rejeté au profit de l'en-tête dédié.
