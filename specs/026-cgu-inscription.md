# 026 — CGU et politique de confidentialité à l'inscription

## Description

### Contexte

Le site ouvre des comptes par trois portes : le formulaire `/inscription`, « Continuer avec
Google » et le lien de connexion par email (qui crée le compte d'une adresse inconnue). Aucune
page ne dit les règles du service ni ce qui est fait des données, et rien n'est accepté à
l'inscription.

### Décisions (2026-12-11)

- Accord par **case à cocher obligatoire** sur le formulaire ; pour Google et le lien de connexion,
  une **mention** avec liens sous les boutons de la page de connexion.
- **Pas d'enregistrement** de la version acceptée dans cette tranche (aucune migration).
- Deux pages : `/cgu` et `/confidentialite`. Les mentions légales (identité de l'éditeur,
  hébergeur) font l'objet d'une tranche suivante.
- Contact publié : `contact@nedellec-julien.fr`.
- Éditeur présenté comme un particulier, service gratuit et sans publicité, sans nom pour l'instant.
- Durée de conservation des sauvegardes inconnue : formulation prudente, à préciser une fois la règle
  de cycle de vie R2 vérifiée.

### Critères d'acceptation

1. `/cgu` affiche « Conditions générales d'utilisation » (titre d'onglet
   « Conditions générales d'utilisation | RecetteFlix ») ; `/confidentialite` affiche
   « Politique de confidentialité » (titre d'onglet « Politique de confidentialité | RecetteFlix »).
   Les deux pages sont publiques et donnent l'adresse de contact en lien `mailto:`.
2. Le formulaire d'inscription porte une case, décochée par défaut, libellée « J'accepte les
   conditions générales d'utilisation et la politique de confidentialité », suivie des liens vers
   les deux pages.
3. Sans la case cochée, « Créer mon compte » n'appelle pas le serveur ; la case est marquée
   invalide, décrite par « Acceptez les conditions et la politique de confidentialité pour créer
   votre compte. » et reçoit le focus si c'est le premier champ en erreur.
4. Case cochée, l'inscription part comme aujourd'hui (corps de requête inchangé).
5. La page de connexion indique, sous « Continuer avec Google », qu'en créant un compte par Google ou
   par lien de connexion on accepte les CGU et la politique de confidentialité, avec les deux liens.
6. Le pied de page mène aux deux pages, connecté ou non.

### Hors périmètre

- Mentions légales ; enregistrement de la version acceptée ; ré-acceptation des comptes existants ;
  bandeau cookies (le site ne dépose que des cookies de session nécessaires).

## Plan technique

- `features/legal/ui/terms-page.ts`, `features/legal/ui/privacy-page.ts` : pages statiques,
  routes lazy `cgu` et `confidentialite` dans `app.routes.ts`, titre par `pageTitle`.
- `features/legal/legal-links.ts` : chemins et adresse de contact, une seule source.
- `features/legal/ui/legal-consent-links.ts` : les deux liens, réutilisés par l'inscription et la
  connexion.
- `sign-up-page.ts` : champ `accepted: boolean` dans le modèle du formulaire, validé par
  `validate` (message du critère 3) ; non transmis au serveur.
- `sign-in-page.ts` : mention sous le bouton Google.
- `site-footer.ts` : colonne « Informations » avec les deux liens.

### Contenu (faits relevés dans le dépôt)

- Données : nom, email, mot de passe haché, photo de profil, recettes et photos, favoris, votes,
  commentaires, groupes, messages ; adresse IP et navigateur des sessions ; journaux techniques.
- Sous-traitants : Cloudflare (tunnel d'accès, stockage R2 UE des photos et des sauvegardes
  chiffrées), Resend (envoi des emails), Google (seulement pour qui choisit « Continuer avec
  Google »).
- Durées : messages un an ; sessions et liens à usage unique purgés un jour après expiration ;
  compteurs anti-abus deux heures ; compte et contenus effacés à la suppression du compte ;
  sauvegardes chiffrées gardées pour une durée limitée.

### Risques & retour arrière

- Texte juridique rédigé sans avis d'un juriste : à relire par l'éditeur avant fusion.
- Retour arrière : revert du commit ; aucune migration ni changement d'API.

### Tranches

1. Pages, case, mention, pied de page (critères 1 à 6).

## Verify

- RED : 30 tests en échec avant le code (case, liens, mention, pied de page absents ; routes
  inconnues renvoyées vers l'accueil).
- GREEN : `pnpm check:quick` → exit 0 (3 347 tests front, 2 701 serveur hors Postgres, build,
  bundle serveur `/api/health` 200).
- Navigateur (front local, API de prod en lecture) :
  - `/inscription` : case décochée, libellée, suivie des deux liens ;
  - `/confidentialite` et `/cgu` : titres d'onglet attendus, focus sur le titre, sous le bandeau,
    sans débordement horizontal, liens `mailto:` et vers le compte ;
  - `/connexion` : mention et liens sous « Continuer avec Google » ; pied de page « Informations ».
- Non fait dans le navigateur : soumettre le formulaire (relié à l'API de prod) ; couvert par les
  tests de page.
