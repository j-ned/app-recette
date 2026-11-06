---
description: Génère `.claude/project-profile.md` par interview, avec auto-détection depuis le repo
---

# AAK — Initialiser le profil-projet

Tu pilotes un interview structuré qui produit `.claude/project-profile.md` à
la racine du repo client. Les 6 agents AAK (`architect`, `qa`,
`angular-expert`, `code-reviewer`, `intake-auditor`, `pr-reviewer`) lisent ce
fichier à chaque invocation.

## Référence

Le template canonique est cherché **dans cet ordre** — le premier trouvé gagne :

```
ls .claude/project-profile.template.md 2>/dev/null                                   # vendoré (marche en CLOUD)
find ~/.claude/plugins -name project-profile.template.md -path '*aak-agents*' 2>/dev/null | head -1
```

Le premier chemin est ce qui rend cette commande jouable depuis une **session
cloud** : le gabarit est vendoré avec les agents (cf. `aak-sync.md`), la commande
ne dépend donc plus d'un plugin installé sur la machine du titulaire. Aucun des
deux ⇒ **arrêter** et demander de lancer `aak init` (ou d'installer le plugin) :
inventer la structure du profil produirait un fichier que les agents ne savent
pas lire.

Lis-le **avant tout** : c'est ta source de vérité pour la structure et le
vocabulaire des sections. Ta sortie doit en reproduire les sections, dans
l'ordre, avec les `<…>` remplacés.

## Garde-fou

Si `.claude/project-profile.md` existe déjà, demande explicitement avant
d'écraser. Propose : (1) écraser, (2) conserver l'existant, (3) renommer
l'existant en `.claude/project-profile.bak.md`.

Si l'utilisateur choisit **conserver** : ne touche pas au profil et saute
directement à l'étape **4 bis** (vendorer les agents dans `.claude/`). C'est le
parcours des titulaires déjà profilés qui veulent juste rendre le dépôt cloud-ready,
sans refaire l'interview.

## Process

### 1. Auto-détecter (lectures parallèles)

- `package.json` — scripts (`test`, `lint`, `build`), deps (state lib type
  NgRx/Akita, validation Zod/Yup, test framework Vitest/Jest/Karma,
  cross-platform Capacitor/Electron), **version majeure Angular** (`@angular/core`)
  ⇒ pré-remplir le champ « Version Angular & détection par défaut » (sur major ≥ 22,
  proposer `OnPush` comme défaut si projet neuf ; sinon `Eager`/explicite — laisser
  l'utilisateur confirmer neuf vs migré), **présence de `zone.js`** dans les
  dépendances ⇒ pré-remplir le champ « Régime zone » (`zone.js` absent =
  `zoneless` ; détection mécanique, pas besoin de confirmer).
- Lockfile présent (`pnpm-lock.yaml` / `yarn.lock` / `package-lock.json`) ⇒
  gestionnaire de paquets.
- **Linter TS** ⇒ pré-remplir le champ `Linter` : `eslint.config.*`/`.eslintrc*`
  (ou `eslint`/`angular-eslint` dans les deps) seul ⇒ `eslint` ; `biome.json`/`biome.jsonc`
  (ou `@biomejs/biome`) seul ⇒ `biome` ; **les deux présents** ⇒ `biome+eslint-a11y`
  (combo recommandé : Biome pour les 3 familles TS, angular-eslint pour le seul bloc
  a11y de template) ; **aucun** ⇒ `aucun`. Pilote quel préréglage sera câblé à l'étape
  de vendoring.
- `angular.json` — `prefix:` (préfixe sélecteur), nom du projet, layout
  `src/app/...`.
- `tsconfig*.json` — quel tsconfig inclut les `*.spec.ts` (source de vérité du
  typecheck).
- Scanner brièvement `src/app/` pour repérer l'arborescence (`features/`,
  `shared/`, `core/` ou autre).

Résume ce qui est détecté en 8-12 bullets et demande à l'utilisateur de
**confirmer ou corriger** d'un bloc, avant l'interview.

### 2. Interview (`AskUserQuestion`, par lots)

Demande **uniquement** ce qui n'a pas été inféré. Regroupe les questions par
section du template pour minimiser les allers-retours.

**Règle de formulation (impérative)** : zéro jargon AAK brut dans une
question (`archéologie`, `intake`, `dimension 1/5`, `carve-out`, `bimodal`,
`circuit-breaker`…). Chaque question commence par **une phrase qui explique
le pourquoi en clair**, puis l'option proposée. Le jargon est OK dans le
fichier produit, jamais dans la question. Si tu te surprends à coller un
terme du template, reformule.

Ordre conseillé :

1. **Projet & langue** — nom (proposer celui d'`angular.json`), langue des
   livrables (FR / EN).
2. **Stack** — confirmer les libs détectées ; si rien détecté pour la
   validation aux frontières, demander ; seuil de promotion en store
   (proposer 3 options : "2+ composants non liés", "3+ pièces + sélecteurs",
   "jamais — signals locaux uniquement"). **Immutabilité** — formuler : « Veux-tu
   que tout soit **immuable par défaut** ? (modèles/données `readonly`, `const`
   par défaut, pas de mutation en place ; l'état ne change qu'en passant par
   l'API d'un signal.) Ça câble des règles lint zéro-faux-positif et guide les
   agents ; les cas particuliers (builders de test, hot path) restent possibles. »
   Proposer `strict` (recommandé) / `off`. **Non tranché ⇒ `off`** (on ne
   l'impose pas).
3. **Naming & arborescence** — confirmer ou corriger les chemins
   `features`/`shared`/`domaine pur`.
4. **Styling & DS** — nom du DS, viewport de référence, 3-5 tokens-clés. Si
   le client n'a pas de DS formalisé, laisser `<aucun>` (ne **pas** inventer
   `--color-primary` etc.).
5. **Tests** — framework (détecté). Pour les **frontières d'I/O**, formuler :
   « Quels mécanismes externes les tests ont-ils le droit de simuler (mocker) ?
   Par défaut, tout le reste s'exécute pour de vrai. Exemples typiques :
   IndexedDB, horloge système, requêtes réseau, source d'aléa. » Pour le
   **carve-out**, formuler : « Y a-t-il des morceaux qui doivent être testés
   directement en unitaire, jamais collapsés dans un test de page ? Typique :
   domaine pur, schémas de validation, primitives UI. » Si une **base/des
   adapters in-memory** sont détectés (ou cités comme fake de persistance),
   demander leur **statut** : « Vos adapters in-memory servent-ils uniquement
   de doublure dans les tests, ou l'application tourne-t-elle réellement
   dessus (pas de backend branché) ? Dans le premier cas les agents ne leur
   écriront jamais de tests dédiés (on ne teste pas ses doublures) ; dans le
   second ils seront testés comme du code applicatif. »
   **Pouvoir de détection de la suite** (même lot) — formuler : « Vos tests
   passent au vert, d'accord — mais passeraient-ils au **rouge** si le code était faux ?
   Le test de mutation répond à ça : il injecte des défauts dans le code modifié
   et vérifie que vos tests les attrapent. Le `code-reviewer` peut le lancer sur
   les fichiers d'une PR et **vous rapporter** ce qui n'est pas couvert — chaque
   défaut survivant pointe une ligne et le cas de test qui manque. Voulez-vous
   l'activer ? » Proposer `stryker` + la **portée** (par défaut : les
   fichiers du diff, composants compris — la discipline de test étant sociable,
   les exclure ne rend pas le run moins cher, cf. skill
   `angular-mutation-testing`), ou `off`. **Non tranché ⇒ `off`.**
   **Si l'utilisateur active** : demander aussi la **commande** (champ `Commande
   de mutation`), au même titre que les commandes canoniques test/lint/build —
   les agents lisent le profil, ils n'improvisent pas d'invocation. Si l'outil
   n'est pas encore installé, le dire et renvoyer au câblage de la skill
   `angular-mutation-testing` (le plugin ne l'installe pas : c'est une
   dépendance du projet, contrairement aux préréglages de lint).
   **Ne proposer aucun seuil chiffré** : c'est advisory, et un seuil qu'on n'a
   pas mesuré sur son propre code est un chiffre inventé. Si l'utilisateur en
   veut un, lui dire de partir des défauts de l'outil et de le fixer après avoir
   vu sa distribution sur quelques PR.
6. **Livraison & réversibilité** — formuler : « Si une régression passe malgré
   tout, combien coûte le retour arrière ? Rollback automatisé en quelques
   minutes, redéploiement manuel, ou irréversible (release store, migration de
   données en production) ? Et une erreur en production vous est-elle signalée
   par un outil, ou par un utilisateur ? » Proposer `continu | manuel |
   irréversible` + l'outil de monitoring (ou `aucun`), et demander si l'app
   **migre de l'état persistant** (IndexedDB versionné, `localStorage`).
   **Préciser que ça ne relâche aucune règle** : ça sert à durcir le scrutin
   quand le retour arrière est cher, et à nommer le risque résiduel — jamais à
   valider plus facilement. Non tranché ⇒ laisser muet (les agents tracent).
7. **Revue UI/design** *(optionnelle)* — outil de scoring visuel (ou
   `<aucun>`), chemin du bundle compilé.
8. **Commentaires** — formuler : « Les agents AAK refusent les commentaires
   qui pointent le passé (réfs ADR/spec/ticket, "ajouté pour…", récits de
   diagnostic, docblocks à rallonge) — un commentaire ne doit porter qu'un
   *why* intemporel. Quel pattern grep utiliser pour repérer ces commentaires
   interdits dans le repo ? » Proposer un default
   (`ADR-[0-9]|spec [0-9]{3}|§ ?[A-Z]|ajouté pour|/\*\*`), demander à
   confirmer / adapter ; demander aussi si un hook `pre-commit` existe.
9. **Patterns projet** *(libre)* — l'utilisateur en liste ; champ vide
   accepté.
10. **Outillage intake** — formuler : « Le `code-reviewer` fait un check
   d'hygiène du repo avant de valider une PR : cycles d'import, dead code,
   dépendances inutilisées, CVEs. Quels outils utiliser pour ces 4 checks ? »
   Proposer un default `madge --circular`, `knip`, `depcheck`,
   `<runner> audit --prod` ; demander à confirmer / retirer.

### 3. Discipline d'écriture

- **N'invente jamais** une valeur que ni le repo ni l'utilisateur n'a
  donnée. Mieux vaut `<aucun>` qu'une convention fictive — les agents
  tracent les règles non vérifiables (dégradation propre).
- **Reste sur les champs du template.** N'ajoute pas de sections.
- **Format** : reproduire la structure du template (mêmes titres, mêmes
  bullets), `<…>` remplacés. Retirer le bloc `> Gabarit. Copie ce
  fichier…` du template (il n'a plus de sens dans le profil final).
  Remplacer par un en-tête court :
  ```
  # Profil-projet AAK — <NOM_DU_PROJET>

  > Généré par `/aak-init-profile`. Adapté à la main si besoin.
  > Les 6 agents AAK lisent ce fichier à chaque invocation.
  ```

### 4. Écrire `.claude/project-profile.md`

- Créer le dossier `.claude/` s'il n'existe pas.
- Écrire le fichier complet.

### 4 bis. Rendre le repo cloud-ready (vendoring)

Sans cette étape, les agents AAK **ne sont jamais présents** dans les containers
cloud (Claude Code on the web), **surtout en mode auto** : l'install user-scope
(`~/.claude/plugins`) ne survit pas à un container éphémère, et la marketplace
n'est pas re-résolue en session non-interactive (dialogue de confiance sauté,
clone trop tardif, `/reload-plugins` désactivé). La seule mécanique fiable est de
**copier les agents dans `.claude/`** et de les committer : ce sont alors des
fichiers natifs du dépôt, chargés avec le clone.

La copie elle-même n'est **pas** ton travail : c'est du `cp` + `chmod`, et la CLI
le fait de façon déterministe, testée, et hors session. Trois cas, dans l'ordre :

1. **`.claude/.aak-version` existe déjà** — le vendoring est en place (c'est
   d'ailleurs ce qui t'a amené ici en session cloud). **Ne recopie rien** : passe
   directement au câblage (point 4). Signale simplement la version lue.

2. **Sinon, si tu peux lancer une commande** — délègue :
   ```
   npx --yes github:AngularKit/aak-agents sync            # source = dernier tag publié
   npx --yes github:AngularKit/aak-agents sync --local    # source = plugin installé, hors ligne
   ```
   La CLI copie agents, skills, `/aak-audit`, `/aak-init-profile`, le gabarit de
   profil, les trois préréglages lint, les checks, les hooks et le gabarit de CI,
   restaure les bits d'exécution, écrit `.claude/.aak-version` et **refuse**
   d'écraser un fichier pré-existant qui n'est pas à AAK. Rends compte de sa
   sortie telle quelle.

3. **Ni l'un ni l'autre** (pas de réseau, pas de plugin, pas de CLI) — signale-le
   dans le rapport et **n'improvise pas la liste des fichiers à copier** : elle
   vit dans `cli/lib/manifest.mjs`, une copie recopiée de mémoire dériverait en
   silence. Le profil, lui, est écrit quand même : il ne dépend d'aucun vendoring.

4. **Câblage du linter TS** (proposer, ne pas imposer) — **suit le champ profil
   `Linter`** (`eslint | biome | biome+eslint-a11y | aucun` ; muet ⇒ auto-détecter :
   `eslint.config.*`/`.eslintrc*` seul ⇒ eslint, `biome.json` seul ⇒ biome, **les deux
   ⇒ biome+eslint-a11y**).

   **Si `eslint`** — config ESLint flat (`eslint.config.{js,mjs,ts}`) : proposer d'y
   brancher le préréglage : `import aak from './.claude/eslint/aak-conventions.mjs';`
   puis `...aak` dans le tableau exporté (+ fusion de `...aakTemplateA11yRules` dans le
   bloc `**/*.html` si angular-eslint). Si la config utilise déjà `no-restricted-syntax`,
   **fusionner** les sélecteurs (ne pas écraser). Pas de config ESLint détectée ⇒ ne rien
   forcer, le signaler dans le rapport.

   **Si `biome`** — `biome.json`/`biome.jsonc` : proposer d'ajouter au tableau
   `plugins` les **six** plugins GritQL vendorés — `"./.claude/biome/aak-effect-in-constructor.grit"`,
   `"./.claude/biome/aak-hex-in-styles.grit"`, `"./.claude/biome/aak-injection-html.grit"`,
   `"./.claude/biome/aak-alias-nu.grit"` et `"./.claude/biome/aak-boucle-genere-tests.grit"`
   (chaînes simples), et
   `{ "path": "./.claude/biome/aak-export-default.grit", "includes": ["**/*.ts", "!**/*-page.ts"] }`
   (l'objet `includes` exclut les pages routées). **Plus les built-ins délégués** dans
   `linter.rules.suspicious` : `noConsole` (`options.allow: ["warn","error"]`),
   `noFocusedTests`, `noSkippedTests`. Ne pas dupliquer une entrée déjà
   présente. **Signaler** les deux exemptions : les familles **Angular** et l'**a11y de
   template** (Biome ne parse ni les décorateurs ni les templates → angular-eslint ou
   jugement), et `expect-expect`/`no-identical-title` (aucun équivalent Biome mesuré).
   Pré-requis Biome installé ; sinon signaler (les `.grit` sont copiés quand même,
   prêts à câbler). Détail et justification : `.claude/biome/README.md`.

   **Si `biome+eslint-a11y`** (combo recommandé) — faire **les deux à la fois, sans
   chevauchement** : (a) câbler les 6 plugins GritQL **et les built-ins** dans
   `biome.json` (comme `biome` ci-dessus) pour les familles TS ; (b) côté angular-eslint,
   fusionner **uniquement** `...aakTemplateA11yRules` et `...aakAngularTemplateRules`
   dans le bloc `**/*.html` existant, plus `...aakAngularRules` dans le bloc `.ts` —
   **ne PAS** ajouter `...aak` (les familles TS ESLint) : Biome les porte déjà, les
   activer aussi côté ESLint doublerait les diagnostics. Résultat : Biome = TS,
   angular-eslint = Angular + a11y de template.

   **Si `aucun`** — rien à câbler côté linter TS ; les conventions mécanisables
   retombent sur le jugement du `code-reviewer`. Le signaler dans le rapport.

   **A11y de template** (même point, si angular-eslint présent) : importer aussi
   l'export nommé — `import aak, { aakTemplateA11yRules } from './.claude/eslint/aak-conventions.mjs';`
   — et **fusionner** `...aakTemplateA11yRules` dans les `rules` du bloc `**/*.html`
   **déjà présent** (posé par `ng add angular-eslint` ; il porte le parser/plugin
   template et, avec le processor inline, lint aussi les `template:` inline AAK). Ne
   **pas** créer de bloc template ni importer plugin/parser (le client les a déjà —
   les redéfinir dupliquerait le pipeline / risquerait un conflit de namespace de
   plugin). Pas de bloc `**/*.html` ni d'angular-eslint détecté ⇒ ne rien forcer, le
   signaler (l'export reste dispo, prêt à câbler).

   **Immutabilité (opt-in — seulement si le profil porte `Immutabilité: strict`)** :
   propose le câblage des règles lint zéro-FP, **selon le champ `Linter`**. Profil
   `off`/muet ⇒ **ne rien câbler** (convention non imposée).
   - **eslint / biome+eslint-a11y** — importer aussi l'export nommé
     **Familles déléguées (ESLint-only)** : fusionner `...aakAngularRules` dans le bloc
     `.ts`, `...aakAngularTemplateRules` dans le bloc `**/*.html` existant, et
     `...aakTestRules` dans le bloc des specs — **avec** `languageOptions: { globals:
     vitest.environments.env.globals }`, sans quoi les règles de test ne voient aucun
     test (échec **muet** : la config paraît câblée et ne vérifie rien). Câbler
     `...aakOnPushRule` **uniquement** si Angular < 22 ou détection `Eager`, et
     `...aakZonelessRules` **uniquement** si le projet est zoneless.
     (`import aak, { aakTemplateA11yRules, aakImmutabilityRules } from './.claude/eslint/aak-conventions.mjs';`)
     et **fusionner** `...aakImmutabilityRules` dans les `rules` du bloc `**/*.ts`.
     `@typescript-eslint/prefer-readonly` est **type-aware** : si le bloc `.ts` n'a pas
     `parserOptions.project` (lint typé), le signaler — la règle ne tournera pas sans info
     de type. (En `biome+eslint-a11y`, l'immutabilité TS peut vivre côté Biome ou ESLint —
     choisir **un seul** côté, jamais les deux.)
   - **biome / biome+eslint-a11y** — proposer d'activer les règles built-in dans
     `biome.json` (`linter.rules.style`) : `useConst`, `noParameterAssign`, et
     `useReadonlyClassProperties` (**mesurée présente depuis Biome 2.1.0** ; sur une
     version antérieure la tranche `readonly` reste ESLint-only/jugement — cf.
     `.claude/biome/README.md`).
     **Pas** de nouveau `.grit` (type-aware, hors de portée GritQL).
   - **aucun** — rien à câbler ; la doctrine immutabilité retombe sur le jugement des
     agents. Le signaler.

5. **Câblage du préréglage Stylelint** (proposer, ne pas imposer). Pendant CSS du
   point 4. Si le repo a Stylelint (config `stylelint.config.{mjs,cjs,js}` /
   `.stylelintrc*` **et** `stylelint` dans les dépendances), proposer d'ajouter
   `'./.claude/stylelint/aak-conventions.mjs'` **en fin** du tableau `extends`. Si
   la config définit déjà `color-no-hex`/`color-named`, signaler le conflit d'ordre
   (la dernière déclaration gagne) plutôt que d'écraser silencieusement. Pas de
   Stylelint détecté ⇒ ne rien forcer, le signaler dans le rapport (le préréglage
   est copié quand même, prêt à câbler le jour où le client ajoute Stylelint).

6. **Licence.** Ces fichiers embarquent le code propriétaire des agents : le
   dépôt doit rester **privé** (cf. `LICENSE`). Ne jamais vendorer dans un dépôt
   public ou partagé avec des non-titulaires.

### 5. Rapport final

Affiche :
- ✅ chemin du profil créé.
- ✅ agents vendorés dans `.claude/` (liste des fichiers copiés + version du
  plugin), ou avertissement si le plugin n'a pas été trouvé localement. Rappel :
  committer `.claude/` pour que les sessions cloud aient les agents ; le dépôt
  doit rester privé.
- Liste des sections laissées `<aucun>` / `<…>` (= ce qui ne sera pas
  vérifié par les agents et sera tracé en finding).
- Rappel : `/aak-init-profile` peut être relancé à tout moment ; le profil est
  éditable à la main, et `/aak-sync` rafraîchit les agents après une mise à jour
  du plugin.

## Anti-patterns à éviter

- Poser 20 questions d'affilée sans regroupement.
- Inventer un design system, des tokens, un pattern projet pour "remplir".
- Écraser silencieusement un profil existant.
- Remplir avec des valeurs « par défaut Angular » non confirmées par le
  client (préfixe `app`, tests Karma, etc.).
