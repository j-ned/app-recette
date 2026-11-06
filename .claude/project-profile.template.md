# Profil-projet de l'équipe AAK — `<NOM_DU_PROJET>`

> **Gabarit.** Copie ce fichier dans `.claude/project-profile.md` à la racine
> de ton repo et remplace chaque `<…>` par la valeur de **ton** projet. Les
> agents de l'équipe AAK (`architect`, `qa`, `angular-expert`, `code-reviewer`,
> `intake-auditor`, `pr-reviewer`) lisent ce fichier à chaque invocation pour
> paramétrer leur discipline universelle Angular sur **tes** conventions maison.
>
> Ce fichier ne porte **que** des **paramètres** — jamais l'allègement d'une
> discipline. La **discipline** (TDD sociable, surface ≥ 3, anti-pattern-matching,
> matrice de contraste calculée, interdiction de rationaliser un hit grep,
> circuit-breaker) reste **universelle**, dans le contrat de chaque agent.
>
> **Profil absent** ⇒ chaque agent applique sa grille universelle seule et
> **trace** toute règle maison non vérifiée (`profil absent : règle X non
> vérifiée`) — aucun agent n'invente de convention.

## Projet & langue

- **Nom du projet** : `<…>`.
- **Langue des livrables** (specs, ADRs, rapports) : `<langue>`. Identifiants de
  code et noms de patterns établis restent en VO.

## Gestionnaire de paquets & commandes canoniques (gates)

- **Gestionnaire** : `<pnpm | npm | yarn | …>`, version `<≥ x>`. Binaire installé :
  `<runner> exec <cmd>` ; ad-hoc : `<runner> dlx <pkg>`. **Aucune** autre commande
  ne franchit les gates.
- **test** (source de vérité du typecheck) : `<commande>` — doit type-checker
  **les `*.spec.ts` incluses** (p. ex. `tsc --noEmit && <runner de test>`). Jamais
  un tsconfig excluant les specs ni un runner transpile-only seul.
- **lint** : `<commande>` (zéro warning, zéro erreur).
- **Linter TS/JS** (pilote quel préréglage AAK est câblé) : `<eslint | biome | biome+eslint-a11y | aucun>`.
  Auto-détectable (`eslint.config.*` / `.eslintrc*` ⇒ eslint ; `biome.json`/`biome.jsonc` ⇒ biome ;
  les **deux** présents ⇒ `biome+eslint-a11y`, le combo recommandé). Les modes :
  - **eslint** ⇒ câbler `.claude/eslint/aak-conventions.mjs` (les 4 familles, dont
    `aakTemplateA11yRules` si angular-eslint). Couverture complète.
  - **biome** ⇒ câbler les plugins GritQL `.claude/biome/*.grit` (3 familles TS ;
    cf. `.claude/biome/README.md`). **L'a11y de template déterministe n'a pas d'équivalent
    Biome** (Biome ne parse pas les templates) → reste au jugement des agents.
  - **biome+eslint-a11y** (hybride recommandé si tu veux Biome **et** le filet a11y) ⇒
    Biome porte les **3 familles TS** (`.claude/biome/*.grit`) **et** angular-eslint ne garde
    **que** son bloc `**/*.html` avec `...aakTemplateA11yRules` — pas les familles TS côté ESLint.
    Les deux linters cohabitent, chacun sur son périmètre ; ne **jamais** activer la même famille
    TS des deux côtés (double diagnostic sur effect/hex/export-default).
  - **aucun** ⇒ les conventions mécanisables retombent sur le jugement du `code-reviewer`
    (rien à câbler).

  Muet ⇒ les commandes détectent depuis le repo ; à défaut, `eslint`.
- **build** : `<commande>` (bundle prod). N'est **pas** la source de vérité des
  types si l'app-tsconfig exclut les specs.
- **invalidation cache** (angle mort « péremption » — à lancer **avant** de
  rejouer un gate ou une preuve RED quand le diff touche le système de cache) :
  `<commande ou « aucun »>` (p. ex. `<runner> nx reset`). **Système(s) de cache
  concerné(s)** : `<lister — p. ex. nx.json, targets project.json, vite.config.*,
  build incrémental tsc>`. Absent ⇒ `qa`, `code-reviewer` et `intake-auditor`
  tracent « invalidation cache non vérifiée » (cf. doctrine des trois angles morts).

## Stack & bibliothèques (choix structurants)

- **Version Angular & détection par défaut** : major `<n>` (p. ex. 22 ; auto-détectable
  depuis `package.json`). **Détection de changement par défaut du projet** :
  `<OnPush (projet Angular 22+ créé neuf) | Eager/Default (Angular < 22, ou projet migré
  via `ng update` qui repasse le défaut en Eager)>`. Pilote si
  `changeDetection: ChangeDetectionStrategy.OnPush` doit être **écrit explicitement** sur
  chaque composant (cf. `angular-expert` § Composants). Muet ⇒ les agents l'écrivent
  explicitement (sûr dans tous les cas).
- **État partagé** : `<lib>` (p. ex. NgRx Signals). **Seuil de promotion en store**
  (conteneur d'état, source de vérité partagée) : `<règle>` (p. ex. partagé entre
  2+ composants non liés OU 3+ pièces + sélecteurs dérivés). Sous le seuil :
  signals locaux.
- **Coordinateur de feature (facade)** : un service injectable qui *front* des
  use-cases / gateways du domaine et les adapte au view (signals, `resource()`)
  **n'est pas un store** — il ne possède pas l'état qu'il expose. Naming : `<règle>`
  (p. ex. suffixe `Facade`, jamais `Store`) ; portée : `<règle>` (p. ex.
  instance-scopé via provider de route/composant). Les critères store vs facade
  sont une **discipline universelle** (cf. contrats `architect` / `code-reviewer`) ;
  ce profil n'en porte que le naming et la portée.
- **Gateway / port (frontière d'I/O)** : un service qui *possède* une traversée
  de frontière (HTTP, storage, SDK natif) et l'expose comme **port injectable**
  doublable in-memory — **ni store ni facade** (il ne porte pas d'état de vue, ne
  coordonne pas). Naming : `<règle>` (p. ex. suffixe `Gateway` ou `Port`, jamais
  `Store`/`Facade`). Discipline universelle (cf. contrats `architect` /
  `code-reviewer`) ; ce profil n'en porte que le naming.
- **Validation aux frontières** : `<lib>` (réponses HTTP, lectures storage, ponts
  form→modèle, navigation state).
- **Persistance** : `<mécanisme>` (p. ex. IndexedDB via une lib, ou backend REST +
  cache). Backend/auth : `<oui/non — préciser>`.
- **Async / réactivité** : `<règle>` (p. ex. `resource()`/`rxResource()`/
  `httpResource()` d'abord ; RxJS réservé aux vrais flux).
- **Cross-platform** : `<aucun | Capacitor | Electron | …>`. Si natif : abstraction
  injectable obligatoire (`InjectionToken` + impl web/native), aucun import direct.
- **Forme des modèles** : `<type | interface>` ; dérivation depuis le schéma de
  validation : `<règle>` (p. ex. `z.infer<typeof Schema>`).
- **Immutabilité (immuable par défaut)** : `<strict | off>`. Convention **opt-in**
  (on ne l'impose pas). `strict` (recommandé) ⇒ tout est immuable par défaut :
  modèles / DTO / config *deeply readonly* (`readonly`, `readonly T[]` /
  `ReadonlyArray<T>`), champs de classe `readonly`, `const` par défaut (`let` sur
  vraie réassignation), **pas de mutation en place** (`push`/`splice`/`sort`/
  affectation de propriété → spread / maj immuable). La **seule mutation
  sanctionnée** passe par l'API d'écriture d'un signal (`set`/`update`) ou
  `patchState` ; un store/facade **n'expose jamais** un `WritableSignal`
  (→ `.asReadonly()` / type `Signal<T>`). **Escape hatches** : accumulateur local
  d'un builder de test, hot path justifié, API framework intrinsèquement mutable
  (`viewChild`, `Subject` d'un vrai flux). En `strict`, les commandes câblent les
  règles lint **zéro-FP** correspondantes selon le champ `Linter` (ESLint :
  `aakImmutabilityRules` — exige le lint **typé**, `parserOptions.project` ; Biome :
  règles built-in `useConst` / `noParameterAssign` / `useReadonlyClassProperties`).
  `off` ⇒ convention désactivée (ni lint ni jugement). Muet ⇒ défaut `off` (tracé —
  non imposé).

## Naming & arborescence

- **Nommage des fichiers** : `<règle>` (p. ex. pas de suffixe `.component.`,
  templates inline).
- **Préfixe sélecteur** : `<préfixe>` (p. ex. `kb-`).
- **Pages de feature** : `<chemin>` (p. ex. `src/app/features/<x>/*-page.ts`).
- **DS / primitives partagées** : `<chemin>` (p. ex. `src/app/shared/ui/**`).
- **Domaine pur** (logique testable hors UI) : `<chemin>` (p. ex. `core/<domaine>/**`).
- **Seuils d'altitude composant** (gate advisory `code-reviewer`, non bloquant) :
  LOC `<N>` (p. ex. 250), lignes de template inline `<T>` (p. ex. 150),
  collaborateurs injectés `<M>` (p. ex. 6). Au-delà, un composant touché par une PR
  est signalé « candidat découpe » (template au-delà du seuil → décomposition en
  sous-composants). Absent ⇒ défauts universels du contrat (250 LOC / 150 l. template
  / 6 deps).

## Styling & design system

- **Règle styling** : `<…>` (p. ex. CSS custom properties, tokens sémantiques ;
  pas de couleur/espacement en dur).
- **Localisation des styles** : `<règle par couche>` (p. ex. `shared/ui/**` inline ;
  `features/**/*-page.ts` → `styleUrl` si bloc ≥ N lignes).
- **Nom du DS / palette** : `<…>`.
- **Tokens-clés** : `<exemples>` (p. ex. `--color-primary`, `--color-surface`,
  `--space-md`).
- **Cible & viewport de référence** : `<…>` (p. ex. PWA mobile-first, 375×667).
- **Tokens cross-platform** (safe-area, gestes) : `<lister ou « aucun »>`.

## Tests

- **Framework** : `<…>` (p. ex. Vitest + Angular Testing Library).
- **Régime zone** (auto-détectable : `zone.js` présent dans les dépendances de
  `package.json` ?) : `<zoneless | zone.js>`. Zoneless ⇒ `fakeAsync`/`tick`/
  `waitForAsync` **interdits** en spec (plantent sans les patches `zone-testing`) ;
  timers via les fake timers du runner (p. ex. `vi.useFakeTimers()`) +
  `await fixture.whenStable()`. Muet ⇒ les agents lisent `package.json` et tracent.
- **Frontières d'I/O** (seuls fakes légitimes — liste **fermée**) : `<lister>`
  (p. ex. IndexedDB, plugins natifs, horloge/timers, réseau, source d'aléa).
- **Statut des adapters in-memory / fakes de persistance** : `<fake test-only
  (jamais de spec dédié — on ne teste pas ses fakes) | implémentation runtime
  (l'app tourne dessus en dev/démo : code applicatif, testable comme tout
  gateway) | aucun>`. Muet ⇒ défaut `fake test-only` (tracé).
- **Carve-out unitaire direct** (sacré, ne pas collapser dans une page) :
  `<lister ou « aucun »>` (p. ex. domaine pur, schémas de validation, primitives UI).
- **Mutation (pouvoir de détection de la suite)** : `<outil + portée | off>`
  (p. ex. `stryker, sur core/<domaine>/** et les presenters`). Convention
  **opt-in**, **advisory** — le `code-reviewer` § 1.7 *rapporte* le score et les
  mutants survivants, il ne rejette pas sur un seuil.
- **Commande de mutation** : `<commande | —>` (p. ex. `pnpm exec stryker run
  --mutate '<portée>'`). Même statut que les commandes canoniques `test`/`lint`/
  `build` : **le profil fait foi, l'agent n'improvise pas d'invocation**. Champ
  `Mutation` renseigné mais commande absente ⇒ l'agent trace `profil incomplet :
  commande de mutation absente` et **saute** l'étape — il ne devine pas une ligne
  de commande. Câblage de l'outil : skill `angular-mutation-testing`.
  Ce que ça mesure : le 4ᵉ angle mort, la *complaisance*. Une suite peut avoir
  réellement tourné, sans warning ni cache, et rester verte **même si le code
  était faux** ; le test de mutation injecte des défauts et vérifie qu'elle les
  **tue**. Chaque survivant pointe **une ligne et le cas qui manque** — c'est ça
  la valeur, pas le pourcentage.
  **Pas de seuil ici, volontairement** : un seuil qu'on n'a pas mesuré sur son
  propre code est un chiffre inventé. Les défauts de Stryker sont
  `{"high": 80, "low": 60, "break": null}` — `break: null` = **il ne casse jamais
  le build**. Pars de là, lis ta distribution sur quelques PR, et fixe *ton* seuil
  ensuite si tu en veux un.
  Aucun score n'atteint 100 % — les mutants *équivalents* (sémantiquement
  identiques à l'original) existent et sont indécidables en général.
  **Portée** : le **diff**, composants compris. La discipline de test AAK étant
  **sociable** (les tests d'un composant couvrent le presenter qu'il utilise),
  restreindre à la couche pure ne rend pas les mutants moins chers — ça réduit
  leur nombre, pas le temps de la suite couvrante. Ce qui se trie utilement,
  c'est le **type** de mutant (logique vs surface de template), via
  `mutator.excludedMutations`. Cf. skill `angular-mutation-testing`.
  Lire le score **sur code couvert**, pas le score global.
  `off`/muet ⇒ étape sautée et tracée, jamais inventée.
- **Property-based (tests par propriétés)** : `<lib + portée | off>` (p. ex.
  `fast-check, sur la couche de dérivation pure`). Convention **opt-in**.
  Complément naturel du champ `Mutation` : la mutation **révèle** les trous de
  test, une propriété bien choisie en **bouche des classes entières** — elle tue
  plus de mutants que dix cas nominaux. Cible : fonctions pures (presenters,
  mapping état→affichage, parsers, réducteurs), **jamais** le DOM, le routing,
  l'I/O ni le temps. `off`/muet ⇒ les agents n'en introduisent pas d'eux-mêmes.
  Doctrine et footguns : skill `angular-property-testing`.
- **Projet de test visuel** (DOM réel, navigateur) : `<nom/config ou « aucun »>`.
- **Glossaire domaine / builders** : `<modèles récurrents>` (p. ex. noms des
  agrégats construits >1× dans les tests, qui méritent un builder).
- **Exemple Router-en-test stable** : `<chemin d'un spec de référence>`.

## Revue UI/design (optionnelle)

> Slot du **rôle de revue UI/design** que résolvent `architect`/`qa`/
> `angular-expert` (tokens décidés, ratios contrôlés, validation visuelle).
> Rempli ⇒ ils coordonnent avec ce rôle. Laissé `<aucun>` ⇒ dégradation
> propre : aucune étape de revue UI référencée (cf. règle « profil absent »).

- **Outil de scoring visuel** : `<plugin/CLI ou « aucun »>`. Absent ⇒ régime de
  validation manuelle/structurelle.
- **Chemin du bundle compilé** (grep des règles `[_nghost-…]`) : `<dist/<projet>/…>`.
- **Composants à forte interaction tactile** (validation interactive séparée) :
  `<exemples de sélecteurs>`.

## Livraison & réversibilité (blast radius)

Le cycle AAK s'arrête au merge, mais **le coût d'une erreur ne s'y arrête pas**.
Ces champs ne relâchent **jamais** une gate — le profil est un fichier de
paramètres, jamais d'allègement de discipline. Ils servent à **calibrer la
sévérité vers le haut** quand un retour arrière est cher, et à rendre le
**risque résiduel** explicite dans le verdict au lieu de le laisser implicite.

- **Réversibilité d'un déploiement** : `<continu | manuel | irréversible | aucun>`
  — `continu` (rollback automatisé en minutes), `manuel` (rollback = redéployer
  la version précédente, dizaines de minutes), `irréversible` (release store
  mobile, artefact signé, migration de données en production : le retour arrière
  n'existe pas ou se compte en jours). Muet ⇒ les agents ne présument rien et
  tracent.
- **Monitoring d'erreurs runtime** : `<outil ou « aucun »>` (p. ex. Sentry).
  Détermine si une régression qui passe les gates serait **détectée** en
  production, ou seulement signalée par un utilisateur.
- **État persistant / migrations** : `<mécanisme ou « aucun »>` (p. ex. IndexedDB
  versionné, `localStorage`). Ce qu'un `git revert` **ne défait pas** : le code
  revient, les données migrées ou supprimées non.

## Revue de PR indépendante (`pr-reviewer`, via `/aak-pr-review`)

> Deux paramètres, tous deux **optionnels**. Ils ne relâchent rien : ils
> calibrent la sévérité **vers le haut** et nomment les frontières que le
> second regard peut vérifier sans les inventer. Muets ⇒ l'agent applique sa
> grille universelle et trace `profil : chemins critiques et frontières non
> appliqués`.

- **Chemins critiques** : `<globs ou « aucun »>` (p. ex. `src/app/core/auth/**`,
  `src/app/core/persistence/**`). Un finding IMPORTANT situé sous l'un de ces
  chemins est rendu **BLOQUANT** — une régression plausible n'a pas le même
  coût partout.
- **Frontières architecturales** : `<règles de dépendance ou « aucune »>`, une
  par ligne, dans le sens interdit (p. ex. `core/** ne dépend pas de
  features/**`, `shared/ui/** n'accède pas au storage`). Une frontière franchie
  **par le diff** est un finding ; une frontière déjà franchie avant la PR
  relève de `/aak-audit`, pas de la revue.

## Politique commentaires (archéologie interdite)

- **Pattern grep d'archéologie** (mécanique, sans jugement) : `<regex>` (p. ex.
  `ADR-[0-9]|spec [0-9]{3}|§ ?[A-Z]|ajouté pour|/\*\*`).
- **Règle** (rappel — universelle) : par défaut **aucun** commentaire ; seul
  légitime = **une ligne** de WHY intemporel non-évident. Interdits : numéro de
  spec/ticket, réf ADR/§, récit de diagnostic/rétro, « ajouté pour X », le QUOI,
  le bloc narratif.
- **Garde-fou `pre-commit`** : `<décrire ou « aucun »>`.

## Patterns projet (respectés ; signalés en finding si violés)

- `<pattern 1>` (p. ex. abstraction native injectable token + impl web/native).
- `<pattern 2>` (p. ex. unions discriminées pour les modèles polymorphes).
- `<pattern 3>` (p. ex. Result pattern sur les mutations de persistance).
- (Ajoute/retire selon ton projet ; vide ⇒ aucun pattern maison vérifié, et c'est tracé.)

## Outillage intake (`intake-auditor`, dimensions 1/5/10)

- `<cycles>` (p. ex. `<runner> dlx madge --circular --extensions ts`) ;
  `<dead code>` (p. ex. `<runner> dlx knip`) ;
  `<deps unused>` (p. ex. `<runner> dlx depcheck`) ;
  `<CVEs>` (p. ex. `<runner> audit --prod`). Dégradation propre si un outil échoue.
- **CI/CD** (dimension 10, **GitHub Actions uniquement**) : workflows
  `<chemin — p. ex. .github/workflows/**>`. Gates **attendus en CI** = les commandes
  canoniques ci-dessus (`test`/`lint`/`build`) ; tout écart CI↔local est un finding.
  Aucun workflow ⇒ `CI non auditée : aucun workflow GitHub Actions` ; provider hors
  GitHub Actions ⇒ `CI non auditée : provider hors GitHub Actions` (trace, dégradation propre).
