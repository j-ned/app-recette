# 016 — Dettes de sécurité et de données personnelles

## Description

### Contexte

Les revues des specs 004 bis, 013, 014 et 015 ont relevé des dettes qui touchent à la sécurité ou
aux données personnelles, laissées hors de leur périmètre. Avec la messagerie (spec 015), le
traitement de données personnelles s'est étendu ; l'utilisateur a demandé le 2026-11-19 de solder
ces dettes avant toute nouvelle fonction. La page `/confidentialite` complète (spec 015, tranche 1)
reste bloquée en attente d'informations de l'utilisateur et n'est pas l'objet de cette spec.

### Dettes à solder

1. **Journaux de Better Auth** (revue 015) : sur `/api/auth/**`, la bibliothèque journalise
   elle-même ses erreurs non-API, potentiellement avec les paramètres d'une requête SQL en échec
   (email, jetons), sans passer par `onError` (corrigé pour le reste de l'API en spec 015).
2. **Table `rate_limits` jamais purgée** (inventaire 015, § 11) : les clés `bucket:IP` et les
   empreintes d'email y restent sans limite de durée, alors que les fenêtres ne durent qu'une
   minute.
3. **Photo d'une recette masquée** (revue 004 bis) : la photo d'une recette masquée par la
   modération reste servie à qui connaît son adresse (objet R2 public, cache immuable).
4. **Course à la suppression de compte** (revue 013) : une requête concurrente pendant la
   suppression d'un compte peut laisser un groupe sans propriétaire.

### Critères d'acceptation

- **CA1 — Journaux d'authentification** : aucune donnée personnelle (email, nom, jeton, mot de
  passe, paramètre SQL) n'apparaît dans un journal émis lors d'une erreur sur `/api/auth/**` ;
  le journal reste exploitable (type d'erreur, route, code) ; les réponses au client ne changent
  pas.
- **CA2 — Purge de la limitation de débit** : les lignes de `rate_limits` dont la fenêtre est
  close depuis plus qu'une durée courte (à fixer au plan) sont effacées automatiquement ; aucune
  limite de débit en cours n'est affectée ; la durée est déclarée pour la future page de
  confidentialité.
- **CA3 — Photo d'une recette masquée** : tant qu'une recette est masquée, sa photo n'est plus
  servie à qui n'a pas le droit de lire la recette (auteur et administration exceptés, selon la
  spec 004 bis) ; rétablir la recette rend la photo de nouveau visible ; le mécanisme et son coût
  (cache, CDN, R2) sont tranchés au plan.
- **CA4 — Suppression de compte concurrente** : quelle que soit la requête concurrente (adhésion,
  départ, transfert), aucun groupe ne se retrouve sans propriétaire après la suppression d'un
  compte ; prouvé sur un vrai Postgres.
- **CA5 — Qualité** : chaque correction a un test de régression nommé d'après le symptôme, vu
  rouge avant le correctif ; migration éventuelle additive, répétée sur une branche Neon jetable
  puis appliquée en production avant la fusion avec l'accord de l'utilisateur ; aucune
  régression de bundle.

### Hors périmètre

- Page `/confidentialite` complète et export des données personnelles (portabilité).
- Jetons OAuth Google stockés en base (comportement par défaut de Better Auth), sauf si le plan
  montre une correction triviale.
- Monitoring d'erreurs (Vercel Observability).
