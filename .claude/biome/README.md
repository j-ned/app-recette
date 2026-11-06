# AAK — préréglage Biome (plugins GritQL + built-ins) des conventions mécanisables

**Pendant Biome du préréglage ESLint** (`../eslint/aak-conventions.mjs`), pour les
dépôts client qui lintent le TS/JS avec **Biome** au lieu d'ESLint (champ profil
`Linter`). Source de vérité : plugin `angular-team`. Ces fichiers sont **VENDORÉS**
dans le dépôt client (`.claude/biome/`) par `/aak-sync` et `/aak-init-profile`, et
**RÉÉCRITS à chaque re-sync** — exactement comme les agents et les autres préréglages.
Une fois câblés dans `biome.json` (action unique), toute règle Biome AAK future
arrive automatiquement au prochain `/aak-sync`.

## La règle de parité

> **Toute convention ajoutée au préréglage ESLint doit apparaître côté Biome** —
> soit comme pendant réel (plugin `.grit` ou règle built-in), soit comme
> **exemption portant son motif**.

Sans cette règle, un client reçoit un filet à deux vitesses selon la valeur d'un
champ de profil : c'est arrivé, et l'écart s'était creusé à 38 règles ESLint
contre 3 plugins Biome.

Elle n'est pas tenue par la mémoire mais par la CI : `tests/biome-preset/run.mjs`
énumère les conventions du préréglage ESLint et **refuse** celle qui n'a ni pendant
ni exemption déclarée (job « Préréglage Biome »). Le tableau ci-dessous est donc la
version lisible d'un manifeste exécutable.

## Les six plugins GritQL

Contrainte structurante du système de plugins Biome (2.x) : **un fichier `.grit` =
un seul pattern top-level** (deux patterns dans le même fichier ⇒ « Failed to
compile the Grit plugin »). Chaque famille vit donc dans son propre fichier, là où
le préréglage ESLint groupe tout dans un `no-restricted-syntax`. Un fichier peut
en revanche porter plusieurs motifs d'une même famille via `or { … }`.

| Fichier | Convention | Pendant ESLint |
| --- | --- | --- |
| `aak-export-default.grit` | `export default` réservé aux pages routées (`*-page.ts`, via l'`includes` du plugin) | `noDefaultExportHorsPage` |
| `aak-hex-in-styles.grit` | couleur hex en dur dans un `styles:` inline → token DS `var(--color-…)` | `noHardcodedColorInStyles` |
| `aak-effect-in-constructor.grit` | `effect()` nu comme instruction du constructeur → propriété nommée | `noBareEffectInConstructor` |
| `aak-injection-html.grit` | `innerHTML` et `bypassSecurityTrust*` — exigent une justification ADR | `noInjectionHtml` |
| `aak-alias-nu.grit` | alias de type nu vers un primitif → branded type ou primitif direct | `noAliasNuVersPrimitif` |
| `aak-boucle-genere-tests.grit` | boucle générant des `it` → `it.each`/`describe.each` | `noBoucleGenerantDesTests` |

### Un piège de transposition, mesuré

`aak-injection-html.grit` a d'abord été écrit avec le seul motif `` `$obj.innerHTML` ``,
transposition directe du sélecteur ESLint `MemberExpression[property.name="innerHTML"]`.
**Mesuré sur Biome 2.5.6 : il ne matche que la LECTURE.** En écriture
(`el.innerHTML = brut`) la cible d'assignation est un nœud distinct dans la
grammaire Biome — donc le pendant était aveugle à la forme dangereuse, celle qui
injecte. Le fichier porte les deux alternatives.

C'est l'illustration de la règle du dépôt : une affirmation sur le comportement
d'un outil tiers s'accompagne d'une mesure. Ici, la mesure, c'est le banc.

## Les règles built-in déléguées

Zéro ligne écrite — ces conventions sont déjà tenues par Biome. À déclarer dans
`biome.json`, section `linter.rules` :

| Règle Biome | Convention | Pendant ESLint |
| --- | --- | --- |
| `suspicious/noConsole` (`allow: ["warn","error"]`) | résidu de debug ; `warn`/`error` restent des canaux assumés | `no-console` |
| `suspicious/noFocusedTests` | `it.only`/`fdescribe` résiduel | `vitest/no-focused-tests` |
| `suspicious/noSkippedTests` | `it.skip`/`xit` résiduel | `vitest/no-disabled-tests` |
| `style/noRestrictedImports` | helpers de zone en zoneless — **opt-in** | `aakZonelessRules` |
| `style/useConst`, `style/noParameterAssign`, `style/useReadonlyClassProperties` | immutabilité — **opt-in** `Immutabilité: strict` | `aakImmutabilityRules` |

## Ce que Biome ne couvre PAS — exemptions déclarées

Deux motifs, tous deux structurels et non un retard de rattrapage :

- **Conventions Angular et a11y de template** (`aakAngularRules`, `aakOnPushRule`,
  `aakAngularTemplateRules`, `aakTemplateA11yRules` — 30 règles). Biome ne parse ni
  les décorateurs Angular ni les templates. Ces familles restent `angular-eslint` :
  c'est exactement ce que le combo `Linter: biome+eslint-a11y` ci-dessous résout.
- **`vitest/expect-expect` et `vitest/no-identical-title`.** Mesuré sur Biome 2.5.6 :
  aucun équivalent (`biome explain` ne connaît ni `useExpectAssertions` ni un pendant
  de `no-identical-title`). Un dépôt Biome-only n'a donc pas le filet déterministe
  « un test qui ne peut pas échouer n'est pas un test » — il retombe sur
  l'échantillonnage qualitatif du `code-reviewer`. À reprendre si le domaine `test`
  de Biome s'étoffe.

## Câblage (Biome 2.x, `biome.json`)

Seul l'export-default est scopé pour **exclure** `*-page.ts` (l'`includes` porte sur
le fichier plugin entier — d'où un fichier dédié) :

```jsonc
{
  "linter": {
    "rules": {
      "suspicious": {
        "noConsole": { "level": "error", "options": { "allow": ["warn", "error"] } },
        "noFocusedTests": "error",
        "noSkippedTests": "error"
      }
    }
  },
  "plugins": [
    "./.claude/biome/aak-effect-in-constructor.grit",
    "./.claude/biome/aak-hex-in-styles.grit",
    "./.claude/biome/aak-injection-html.grit",
    "./.claude/biome/aak-alias-nu.grit",
    "./.claude/biome/aak-boucle-genere-tests.grit",
    {
      "path": "./.claude/biome/aak-export-default.grit",
      "includes": ["**/*.ts", "!**/*-page.ts"]
    }
  ]
}
```

Pré-requis : Biome installé côté client (`@biomejs/biome`). Sans Biome, il n'y a rien
à câbler — les commandes le signalent dans leur rapport plutôt que de forcer. Un dépôt
qui linte avec **ESLint** seul ignore ce dossier : il câble `../eslint/aak-conventions.mjs`
à la place.

### Zoneless (opt-in — si le profil déclare le projet zoneless)

```jsonc
{
  "linter": {
    "rules": {
      "style": {
        "noRestrictedImports": {
          "level": "error",
          "options": {
            "paths": {
              "@angular/core/testing": {
                "importNames": ["fakeAsync", "waitForAsync", "flushMicrotasks", "tick", "flush"],
                "message": "Helper de zone dans un projet zoneless — plante au RUNTIME, pas au lint. Utilise les fake timers du runner puis `await fixture.whenStable()`."
              }
            }
          }
        }
      }
    }
  }
}
```

**La forme `importNames` n'est pas cosmétique** : interdire le module entier
casserait `TestBed`, parfaitement légitime en zoneless. Biome la supporte (mesuré
sur 2.5.6), la parité avec `no-restricted-imports` est donc exacte. Le corpus propre
porte le cas (`zoneless-ok.spec.ts`) — vérifié en élargissant la règle au module :
le banc rougit.

## Immutabilité (immuable par défaut) — règles built-in, pas de `.grit`

La convention **opt-in** `Immutabilité: strict` (champ profil) se câble via les
**règles built-in** de Biome, **pas** via un plugin GritQL. Raison : la règle-clé
(« champ jamais réassigné → `readonly` ») est **type-aware** — elle exige de savoir si
le champ est muté ailleurs. GritQL est **structural** (aucune info de type) : un
`.grit` qui flaggerait les champs non-`readonly` produirait des **faux positifs**
(champs réellement réassignés en méthode). Ça violerait la barre zéro-FP du préréglage.

```jsonc
{
  "linter": {
    "rules": {
      "style": {
        "useConst": "error",
        "noParameterAssign": "error",
        "useReadonlyClassProperties": "error"
      }
    }
  }
}
```

- `useConst` ⇔ `prefer-const` ; `noParameterAssign` ⇔ `no-param-reassign`.
- `useReadonlyClassProperties` ⇔ `@typescript-eslint/prefer-readonly`. **Mesurée
  présente depuis Biome 2.1.0** (`biome explain useReadonlyClassProperties`) — donc
  disponible sur toute installation 2.x à jour. Sur une version antérieure, cette
  tranche reste ESLint-only ou au jugement des agents.

Le **reste** de la doctrine immutabilité (modèles *deeply readonly*, exposition
`.asReadonly()` / `Signal<T>` d'un store/facade, pas de mutation en place de structures
partagées) n'est pas mécanisable sans faux positifs → **jugement** des agents.

## Combo recommandé : Biome (TS) + angular-eslint (templates & conventions Angular)

Comme Biome ne couvre **pas** les familles Angular, le meilleur setup pour un dépôt qui
veut Biome **et** le filet déterministe complet (champ profil `Linter: biome+eslint-a11y`)
répartit les rôles **sans chevauchement** :

- **Biome** porte les **familles TS** (les six `.grit` + les built-ins ci-dessus) — via `biome.json`.
- **angular-eslint** ne garde **que** son bloc `**/*.html` avec `...aakTemplateA11yRules`
  et `...aakAngularTemplateRules`, plus `...aakAngularRules` sur le bloc `.ts` —
  **pas** `...aak` (les familles TS ESLint), sinon les conventions portées par Biome
  seraient diagnostiquées **deux fois**.

Les deux linters cohabitent, chacun sur son périmètre. Règle unique : **ne jamais
activer la même famille TS des deux côtés**. (Câbler les familles TS des deux linters
« pour être sûr » est le seul piège — c'est du double diagnostic, pas une double
sécurité.)
