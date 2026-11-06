// AAK — préréglage ESLint des conventions *mécanisables*.
//
// Source de vérité : plugin angular-team. Ce fichier est VENDORÉ dans le dépôt
// client (`.claude/eslint/aak-conventions.mjs`) par `/aak-sync` et `/aak-init-profile`,
// et RÉÉCRIT à chaque re-sync — exactement comme les agents. Conséquence : une
// fois le préréglage câblé dans `eslint.config.js` (action unique), toute règle
// AAK future arrive automatiquement au prochain `/aak-sync`, sans rien à reprendre
// côté client.
//
// Ce préréglage ne porte QUE des conventions déterministes (vérifiables sans
// jugement). Les conventions de jugement (builder en test, altitude composant,
// pertinence des tests) restent dans les prompts d'agents — inlintables par nature.
//
// Quatre familles de règles ici :
//   1. Forme d'export — `export default` réservé aux pages routées (`*-page.ts`).
//   2. CSS-in-TS — pas de couleur hexadécimale en dur dans les `styles:` inline
//      d'un `@Component`. C'est le pendant côté `.ts` du préréglage Stylelint
//      (`../stylelint/aak-conventions.mjs`) : Stylelint ne parse que les fichiers
//      `.css`/`.scss` extraits, alors que la convention AAK garde l'essentiel du
//      CSS **inline dans le décorateur** (`styles: \`…\``, cf. angular-expert
//      § Style) — hors de portée de Stylelint. ESLint, lui, parse le `.ts` : la
//      règle attrape donc le hex écrit inline, là où Stylelint ne voit rien.
//      (Les couleurs *nommées* inline ne sont pas mécanisées ici : les détecter
//      par regex sur le texte CSS brut génère des faux positifs — elles restent au
//      jugement `angular-expert`/`qa`. Stylelint les couvre sur les `.css` extraits.)
//   3. A11y de template (déterministe) — export NOMMÉ `aakTemplateA11yRules`, la
//      tranche mécanisable de la doctrine du skill `angular-accessibility` (le reste
//      — focus au routing, région live, nom divergent — reste au jugement du skill,
//      inlintable). Ces règles sont `@angular-eslint/template/*` : elles n'ont de
//      sens que dans un bloc où le **plugin** + **parser** de template angular-eslint
//      sont enregistrés. Comme les templates AAK sont **toujours inline** (jamais de
//      `.html` ; cf. angular-expert § Composants), c'est le **processor inline** du
//      client (`processInlineTemplates`, déjà posé par `ng add angular-eslint`) qui
//      extrait le `template:` en HTML virtuel lintable. Le préréglage n'embarque donc
//      **ni** le plugin **ni** le parser **ni** le processor (les redéfinir
//      dupliquerait le pipeline du client et risquerait un conflit de namespace de
//      plugin) : il **exporte seulement les règles**, à fusionner dans le bloc
//      `**/*.html` **existant** du client. Ainsi le filet a11y arrive et se met à jour
//      au re-sync, sans nouvelle dépendance dans le préréglage.
//   4. Réactivité — pas d'`effect()` nu comme instruction du constructeur : un
//      effect doit être une **propriété nommée** (`readonly xxxEffect = effect(…)`).
//      Déterministe (la forme AST se lit sans jugement) et zéro faux positif : on
//      ne matche QUE l'instruction nue du constructeur, jamais un `effect()` déjà
//      affecté à un champ/variable. Pendant côté `.ts` du garde-fou client (le
//      feedback l'outillait via un plugin Biome — même convention, portée ici aussi).
//
// Plus un export nommé OPT-IN, hors du tableau par défaut (comme `aakTemplateA11yRules`) :
//   - `aakImmutabilityRules` — immutabilité (immuable par défaut). Câblé par les
//     commandes UNIQUEMENT si le profil porte `Immutabilité: strict` (convention
//     configurable, jamais imposée). `prefer-readonly` (type-aware) + `prefer-const`
//     + `no-param-reassign` — la tranche zéro-FP ; le reste reste au jugement.
//
// Câblage (flat config, ESLint 9+) :
//
//   import aak, { aakTemplateA11yRules } from './.claude/eslint/aak-conventions.mjs';
//   export default [
//     // …ta config (typescript-eslint, angular-eslint)…
//     ...aak,
//     {
//       // bloc template déjà présent (posé par angular-eslint) — y fusionner les règles a11y AAK :
//       files: ['**/*.html'],
//       // …parser + plugin @angular-eslint/template déjà là…
//       rules: { ...aakTemplateA11yRules /*, …tes règles template… */ },
//     },
//   ];
//
// ⚠️ Footgun `no-restricted-syntax` : ESLint ne *fusionne* pas deux déclarations
// de la même règle — la dernière config qui matche un fichier gagne. Si ta config
// utilise déjà `no-restricted-syntax`, ne te contente pas de spread `...aak` :
// FUSIONNE les sélecteurs dans une seule entrée, sinon l'un écrase l'autre.
// Les commandes `/aak-sync` et `/aak-init-profile` gèrent cette fusion au câblage.
// Pour la même raison, en interne, la config « couleur » (sur **tous** les `.ts`)
// et la config « export default » (qui exclut `*-page.ts`) se recouvrent : la
// seconde RÉ-INCLUT les sélecteurs couleur pour ne pas les perdre sur les fichiers
// non-page (cf. `noHardcodedColorInStyles` ci-dessous).

/** Interdit `export default` — réservé aux pages routées (désactivé sur `*-page.ts`). */
const noDefaultExportHorsPage = {
  selector: 'ExportDefaultDeclaration',
  message:
    "export default est réservé aux pages routées (*-page.ts) — il autorise la forme " +
    "concise loadComponent: () => import('./xxx-page'). Tout autre symbole (composant " +
    'non-page, service, store/facade, directive, pipe, InjectionToken, const, type) ' +
    'est un export nommé, importé par son nom dans imports/providers. (Convention AAK angular-expert.)',
};

/**
 * Interdit une couleur hexadécimale littérale dans les `styles:` inline d'un
 * composant (template literal ou string, `styles: \`…\`` comme `styles: [\`…\`]`).
 * Toute couleur passe par un token du design system (`var(--color-…)`).
 * `#RGB` / `#RGBA` / `#RRGGBB` / `#RRGGBBAA` ; ignore `var(--…)`, `url(#id)` (le
 * fragment n'est pas un hex valide sauf id volontairement nommé en hex, rarissime
 * en styles inline). Pendant côté `.ts` de `color-no-hex` (Stylelint, côté `.css`).
 */
const HEX_IN_STYLES = '#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\\b';
const hexColorMessage =
  'Couleur hexadécimale en dur interdite dans les styles inline — passe par un token ' +
  'du design system (var(--color-…)). Pas de couleur littérale dans un composant. ' +
  '(Convention AAK angular-expert § Style ; pendant .ts du préréglage Stylelint.)';
const noHardcodedColorInStyles = [
  {
    selector: `Property[key.name="styles"] TemplateElement[value.raw=/${HEX_IN_STYLES}/]`,
    message: hexColorMessage,
  },
  {
    selector: `Property[key.name="styles"] Literal[raw=/${HEX_IN_STYLES}/]`,
    message: hexColorMessage,
  },
];

/**
 * Interdit un appel `effect()` **nu** (instruction non affectée) directement dans
 * le corps du constructeur. Un effect doit être une **propriété nommée** :
 * `private readonly xxxEffect = effect(() => …)`. Une propriété nommée est
 * découvrable (le nom porte l'intention), donne accès à l'`EffectRef` (cleanup,
 * `.destroy()`), et ne se noie pas dans le corps du constructeur comme un effet
 * anonyme. Le sélecteur cible UNIQUEMENT l'instruction nue enfant direct du bloc
 * constructeur : un `effect()` affecté à un champ (`x = effect(…)`) ou à une
 * variable ne matche pas — d'où zéro faux positif.
 */
const noBareEffectInConstructor = {
  selector:
    'MethodDefinition[kind="constructor"] > FunctionExpression > BlockStatement > ExpressionStatement > CallExpression[callee.name="effect"]',
  message:
    'effect() nu dans le constructeur interdit — affecte-le à une propriété nommée ' +
    '(private readonly xxxEffect = effect(() => …)) : découvrable, porteuse de ' +
    "l'EffectRef, non noyée dans le corps du constructeur. (Convention AAK angular-expert § Réactivité.)",
};


/**
 * Injection HTML et contournement du sanitizer — pendant `.ts` du check
 * `[securite]`. Déterministe : la forme AST se lit sans jugement. Un usage
 * légitime existe (rendu de contenu déjà assaini) mais il exige une
 * justification ADR — d'où `error` et non `warn` : la levée est un acte
 * explicite (`eslint-disable-next-line` + motif), pas un silence.
 */
const noInjectionHtml = [
  {
    selector: 'MemberExpression[property.name="innerHTML"]',
    message:
      "innerHTML interdit — passe par l'interpolation Angular ou un rendu assaini. " +
      'Usage légitime uniquement avec justification ADR explicite. (Convention AAK § Sécurité.)',
  },
  {
    selector: 'CallExpression[callee.property.name=/^bypassSecurityTrust/]',
    message:
      'bypassSecurityTrust* contourne le sanitizer Angular — exige une justification ADR ' +
      'explicite (source de la donnée, garantie d\'assainissement). (Convention AAK § Sécurité.)',
  },
];

/**
 * Alias de type **nu** vers un primitif — pendant `.ts` du check `[alias-nu]`.
 * `type UserId = string` n'apporte AUCUNE type-safety : `UserId` reste
 * assignable depuis n'importe quel `string`. Soit un branded type
 * (`type UserId = string & { readonly __brand: 'UserId' }`), soit le primitif
 * directement.
 *
 * Portée volontairement plus ÉTROITE que le check du script : seul l'alias
 * **direct** est flagué. Un `number | null` ou un `'a' | 'b'` sont légitimes et
 * fréquents — les inclure produirait des faux positifs. Le branded type, lui,
 * est une `TSIntersectionType` : il ne matche pas, par construction.
 */
const noAliasNuVersPrimitif = ['TSStringKeyword', 'TSNumberKeyword', 'TSBooleanKeyword'].map(
  (kw) => ({
    selector: `TSTypeAliasDeclaration > ${kw}`,
    message:
      'Alias de type nu vers un primitif — aucune type-safety (il reste assignable depuis ' +
      "n'importe quelle valeur du primitif), juste du bruit. Soit un branded type " +
      "(type X = string & { readonly __brand: 'X' }), soit le primitif directement. " +
      '(Convention AAK code-reviewer § 2.)',
  }),
);

/**
 * Boucle qui **génère** des `it` — pendant `.ts` du check `[tests-interdits]`.
 * Un cas cassé doit être nommé au runner : `it.each`/`describe.each`, jamais un
 * `for`/`forEach` qui fabrique des tests anonymes.
 *
 * C'est ici que le lint bat franchement le script. La version bash a dû compter
 * les accolades pour décider de l'imbrication, après qu'une heuristique de
 * proximité eut produit **41 faux positifs sur un vrai dépôt** (0.40.0). Un
 * sélecteur ESLint lit l'AST : il exige que le `it(` soit un DESCENDANT de la
 * boucle. Une boucle écrite *dans* un test — le faux positif d'origine — ne
 * matche pas, par construction et non par ruse.
 */
const noBoucleGenerantDesTests = ['ForOfStatement', 'ForInStatement', 'ForStatement']
  .map((boucle) => `${boucle} CallExpression[callee.name=/^(it|test)$/]`)
  .concat('CallExpression[callee.property.name="forEach"] CallExpression[callee.name=/^(it|test)$/]')
  .map((selector) => ({
    selector,
    message:
      'Boucle générant des tests — passe à it.each/describe.each : un cas cassé doit être ' +
      'nommé au runner, pas noyé dans une itération anonyme. (Convention AAK qa § Tests.)',
  }));

/**
 * Tous les sélecteurs `no-restricted-syntax` du préréglage, en UNE liste.
 * Raison : ESLint ne fusionne pas deux déclarations de la même règle (cf.
 * l'avertissement en tête de fichier). Chaque bloc de config doit donc re-lister
 * l'intégralité des sélecteurs qu'il veut conserver. Les centraliser ici évite
 * qu'un ajout futur ne soit oublié dans l'un des blocs — et donc silencieusement
 * désactivé sur une partie des fichiers.
 */
const tousLesSelecteurs = [
  ...noHardcodedColorInStyles,
  noBareEffectInConstructor,
  ...noInjectionHtml,
  ...noAliasNuVersPrimitif,
  ...noBoucleGenerantDesTests,
];

/**
 * A11y de template — tranche déterministe du skill `angular-accessibility`.
 * À fusionner dans le bloc template `.html` du client (où le plugin/parser template
 * angular-eslint sont enregistrés ; templates AAK inline → extraits en HTML virtuel
 * par le processor inline du client). Ce qui reste au jugement du skill (focus au
 * changement de route, `aria-live` d'un statut async, nom accessible qui diverge du
 * visible) n'est PAS ici — inlintable sans faux positifs.
 * @type {Record<string, 'error'>}
 */
export const aakTemplateA11yRules = {
  // Élément non-interactif rendu interactif → doit être focusable + activable clavier.
  '@angular-eslint/template/click-events-have-key-events': 'error',
  '@angular-eslint/template/mouse-events-have-key-events': 'error',
  '@angular-eslint/template/interactive-supports-focus': 'error',
  // Nom accessible / contenu.
  '@angular-eslint/template/alt-text': 'error',
  '@angular-eslint/template/elements-content': 'error',
  '@angular-eslint/template/label-has-associated-control': 'error',
  // ARIA valide et complet.
  '@angular-eslint/template/valid-aria': 'error',
  '@angular-eslint/template/role-has-required-aria': 'error',
  // Focus & tabulation.
  '@angular-eslint/template/no-autofocus': 'error',
  '@angular-eslint/template/no-positive-tabindex': 'error',
  // Structure.
  '@angular-eslint/template/no-distracting-elements': 'error',
  '@angular-eslint/template/table-scope': 'error',
};

/**
 * Conventions Angular que **`angular-eslint` tient déjà**. Rien n'est écrit ici :
 * on délègue, et on retire d'autant la prose des contrats d'agents. Une règle
 * qu'un plugin tiers vérifie mieux qu'un prompt n'a rien à faire dans un prompt.
 *
 * Comme `aakTemplateA11yRules`, ce bloc **n'embarque pas le plugin** : il exporte
 * seulement les règles, à fusionner dans le bloc `.ts` du client où
 * `@angular-eslint` est déjà enregistré. Redéfinir le plugin dupliquerait le
 * pipeline client et risquerait un conflit de namespace.
 *
 * Ce qui est ici correspond 1:1 à des lignes de la checklist § 2 du
 * `code-reviewer` — lignes qui en sortent d'autant.
 * @type {Record<string, 'error'>}
 */
export const aakAngularRules = {
  // « Pas de NgModule sans justification » — composants/directives/pipes standalone.
  '@angular-eslint/prefer-standalone': 'error',
  // « inject(), jamais la constructor injection ».
  '@angular-eslint/prefer-inject': 'error',
  // « input()/output()/model(), pas de décorateurs @Input/@Output ».
  '@angular-eslint/prefer-signals': 'error',
  '@angular-eslint/no-inputs-metadata-property': 'error',
  '@angular-eslint/no-outputs-metadata-property': 'error',
  '@angular-eslint/no-input-rename': 'error',
  '@angular-eslint/no-output-rename': 'error',
  '@angular-eslint/no-output-native': 'error',
  '@angular-eslint/prefer-output-readonly': 'error',
  // Footgun que NOS contrats ne couvraient pas : une opération logique sur le
  // signal au lieu de sa valeur (`if (this.actif)` — toujours vrai, branche
  // morte). ⚠️ TYPE-AWARE, mode d'échec muet : exige `parserOptions.project` ET
  // des types `@angular/core` résolvables. Sans ça la règle ne dit rien, sans
  // le signaler. (Mesuré : elle reste silencieuse tant qu'@angular/core n'est
  // pas installé — elle ne porte pas sur l'interpolation de template.)
  '@angular-eslint/no-uncalled-signals': 'error',
  // Hygiène de cycle de vie — déterministe, zéro jugement.
  '@angular-eslint/use-lifecycle-interface': 'error',
  '@angular-eslint/contextual-lifecycle': 'error',
  '@angular-eslint/no-empty-lifecycle-method': 'error',
};

/**
 * `OnPush` explicite — **séparé du bloc ci-dessus, et opt-in**, pour une raison
 * de version et non de goût.
 *
 * La checklist § 2 est **version-aware** : sur Angular < 22 (ou un projet migré
 * en `Eager`), `changeDetection: OnPush` doit être explicite ; sur Angular 22+
 * neuf, `OnPush` est le **défaut framework** et son absence n'est **pas** un
 * défaut. Or la règle flague l'absence. La câbler partout produirait donc un
 * faux positif sur exactement les projets les plus récents — la faute que le
 * corpus propre existe pour attraper.
 *
 * Les commandes ne la câblent que si le profil porte une détection par défaut
 * `Eager` ou une version Angular < 22.
 * @type {Record<string, 'error'>}
 */
export const aakOnPushRule = {
  '@angular-eslint/prefer-on-push-component-change-detection': 'error',
};

/**
 * Conventions de **template** non-a11y (le pendant a11y est
 * `aakTemplateA11yRules`). Même câblage : à fusionner dans le bloc des fichiers
 * `.html` du client, où le parser et le plugin template sont déjà enregistrés.
 * @type {Record<string, 'error'>}
 */
export const aakAngularTemplateRules = {
  // « Control flow moderne uniquement : @if / @for / @switch » — plus de *ngIf.
  '@angular-eslint/template/prefer-control-flow': 'error',
  '@angular-eslint/template/no-empty-control-flow': 'error',
};

/**
 * Discipline de test que **`eslint-plugin-vitest` tient déjà**. À fusionner dans
 * le bloc des specs du client (fichiers `.spec.ts`).
 *
 * `expect-expect` est le plus important des trois : c'est la doctrine centrale
 * de ce plugin — « un test qui ne peut pas échouer n'est pas un test » — rendue
 * **déterministe**. Elle était jusqu'ici chassée à la main par l'échantillonnage
 * qualitatif du `code-reviewer`.
 * @type {Record<string, 'error'>}
 */
export const aakTestRules = {
  'vitest/no-focused-tests': 'error',
  'vitest/no-disabled-tests': 'error',
  'vitest/expect-expect': 'error',
  'vitest/no-identical-title': 'error',
};

// ⚠️ MODE D'ÉCHEC MUET, mesuré. Sauf `no-focused-tests`, ces règles ne voient un
// test que si `describe`/`it` sont RÉSOLUS : soit importés de `vitest`, soit
// déclarés en globals. Une suite en `globals: true` qui n'importe rien les rend
// silencieuses — la config a l'air câblée et ne vérifie rien. Déclarer donc :
//
//   import vitest from 'eslint-plugin-vitest';
//   { files: ['**/*.spec.ts'], plugins: { vitest },
//     languageOptions: { globals: vitest.environments.env.globals },
//     rules: { ...aakTestRules } }
//
// (Piège annexe : un `declare const it` local en tête de spec MASQUE le global
// et rend les règles muettes malgré la config — vécu en écrivant le banc.)

/**
 * Helpers de zone interdits en **zoneless** — pendant `.ts` du check
 * `[zoneless-helpers]`. **Opt-in**, câblé par les commandes UNIQUEMENT si le
 * profil déclare le projet zoneless : sur un projet avec `zone.js`, ces helpers
 * sont parfaitement légitimes et la règle serait un faux positif systématique.
 *
 * Sans `zone.js`, `fakeAsync`/`waitForAsync`/`flushMicrotasks` ne plantent pas au
 * lint mais **au runtime**, dans un test — c'est-à-dire tard, et souvent avec un
 * message qui ne pointe pas la cause. Le remplacement est les fake timers du
 * runner + `await fixture.whenStable()`.
 *
 * `no-restricted-imports` plutôt qu'un sélecteur : on interdit la **provenance**,
 * donc un `fakeAsync` défini localement (ou importé d'ailleurs) n'est pas visé.
 * @type {Record<string, unknown>}
 */
export const aakZonelessRules = {
  'no-restricted-imports': [
    'error',
    {
      paths: [
        {
          name: '@angular/core/testing',
          importNames: ['fakeAsync', 'waitForAsync', 'flushMicrotasks', 'tick', 'flush'],
          message:
            'Helper de zone dans un projet zoneless — plante au RUNTIME, pas au lint. ' +
            'Utilise les fake timers du runner puis `await fixture.whenStable()`. ' +
            '(Convention AAK — skill angular-async-testing.)',
        },
      ],
    },
  ],
};

/**
 * Immutabilité (immuable par défaut) — tranche déterministe **zéro faux positif**.
 * **Opt-in** : câblée par `/aak-init-profile` & `/aak-sync` UNIQUEMENT si le profil
 * porte `Immutabilité: strict` (convention configurable, jamais imposée). À fusionner
 * dans le bloc TS du client (celui des fichiers `.ts`), au même titre que `...aak`.
 *
 * Ne porte QUE ce qui est mécanisable sans jugement ni faux positif :
 *   - `@typescript-eslint/prefer-readonly` — champ privé jamais réassigné hors
 *     constructeur → `readonly`. **Type-aware** : exige le lint typé côté client
 *     (`parserOptions.project` renseigné) ; sans info de type la règle ne tourne pas.
 *   - `prefer-const` — `let` jamais réassigné → `const`.
 *   - `no-param-reassign` — réassignation d'un paramètre interdite.
 *
 * Volontairement EXCLUES (violent la barre zéro-FP) : `prefer-readonly-parameter-types`
 * et `eslint-plugin-functional` (`immutable-data`, `prefer-readonly-type`) — bruyantes
 * sur les API mutables légitimes d'Angular (`signal.set`, `patchState`, DOM). Le reste
 * de la doctrine immutabilité (modèles *deeply readonly*, exposition `.asReadonly()`/
 * `Signal<T>`, pas de mutation en place) reste au **jugement** des agents — inlintable
 * sans faux positifs.
 * @type {Record<string, 'error'>}
 */
export const aakImmutabilityRules = {
  '@typescript-eslint/prefer-readonly': 'error',
  'prefer-const': 'error',
  'no-param-reassign': 'error',
};

/** @type {import('eslint').Linter.Config[]} */
export default [
  {
    // Couleur + effect nu : sur TOUS les `.ts` (pages incluses — un hex inline et un
    // effect() nu dans le constructeur y sont aussi interdits).
    name: 'aak/no-hardcoded-color-in-styles',
    files: ['**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...tousLesSelecteurs],
      // Résidu de debug — pendant `.ts` du check `[securite]`. `warn`/`error`
      // restent permis : ce sont des canaux de diagnostic assumés, pas un oubli.
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    // Export default : tous les `.ts` SAUF les pages. Re-liste les sélecteurs couleur
    // ET effect nu car cette config gagne sur les fichiers non-page (dernière
    // déclaration de la règle) — sans ça, ces sélecteurs ne seraient plus vérifiés
    // hors des pages.
    name: 'aak/export-default-reserve-aux-pages',
    files: ['**/*.ts'],
    ignores: ['**/*-page.ts'],
    rules: {
      'no-restricted-syntax': ['error', noDefaultExportHorsPage, ...tousLesSelecteurs],
    },
  },
];
