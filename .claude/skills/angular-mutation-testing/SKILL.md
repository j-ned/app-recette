---
name: angular-mutation-testing
description: Mesurer si une suite de tests serait rouge si le code était faux — score de mutation sur le diff, lecture des survivants, portée utile. Déclencher quand le champ profil `Mutation` est renseigné et qu'une gate de PR doit rapporter un score, quand une suite verte à couverture haute inspire quand même de la méfiance, quand un survivant doit être trié (trou réel vs mutant équivalent), ou pour câbler l'outil. Couvre le choix du score (`total` vs `covered`), la lecture du rapport JSON plutôt que de la table ASCII, la portée (diff et couche pure d'abord), l'anti-gaming, et les footguns d'outillage mesurés — incompatibilité TypeScript 7, découverte de plugins sous pnpm, score non reproductible sans graine figée.
---

# Score de mutation — la suite serait-elle rouge si le code était faux ?

> **Périmètre.** Convention **opt-in**, statut **advisory**. Ce skill porte la
> doctrine et les mesures ; le `code-reviewer` § 1.7 ne garde que l'obligation de
> sortie. Rien ici ne rend un verdict REJECTED.

## Le problème — l'angle mort « complaisance »

Les gates classiques prouvent que la suite a **tourné** et qu'elle est **verte**.
Aucune ne prouve qu'elle serait **rouge si le code était faux**. C'est le
quatrième angle mort d'un signal vert, après l'étroitesse, l'omission et la
péremption.

Le test de mutation est la seule réponse mécanique à cette question : il injecte
des défauts dans le code du diff et vérifie que la suite les **tue**. Un mutant
**survivant** est une modification du comportement que personne n'a remarquée.

## Statut : advisory, jamais bloquant

Tu **rapportes** le score et les survivants ; tu ne rends **pas** REJECTED sur un
seuil. Deux raisons, et la seconde est la vraie :

1. l'outil ne casse pas le build par défaut — ses seuils, lus dans son propre
   rapport, sont `{"high": 80, "low": 60, "break": null}` : `break` à `null`
   signifie « ne fait jamais échouer ». Bloquer est un réglage avancé, qui
   suppose de connaître la distribution de son propre code ;
2. **AAK n'a pas cette distribution.** Un seuil posé sans mesure n'est ni un
   garde-fou ni une information : c'est un chiffre inventé. Le jour où un projet
   aura mesuré ses scores sur plusieurs PR, il pourra fixer *son* seuil et
   demander une gate bloquante — pas avant.

**Déclencheur** : champ profil `Mutation` (outil + portée). `off` ou muet ⇒ étape
**sautée** et **tracée**. Ne l'invente pas, et **ne présente jamais un APPROVED
comme adossé à un score qui n'a pas été mesuré**.

## Quel score lire — la colonne `covered`

L'outil rend **deux** chiffres côte à côte, sous l'en-tête `% Mutation score` :

```
File      |  total | covered | # killed | # timeout | # survived | # no cov | # errors |
All files |  69.57 |   72.73 |       16 |         0 |          6 |        1 |        0 |
```

- `total   = (Killed + Timeout) / (Killed + Timeout + Survived + NoCoverage)`
- `covered = (Killed + Timeout) / (Killed + Timeout + Survived)`

C'est **`covered`** qu'on lit : `total` pénalise aussi le code **non couvert**, ce
que la couverture dit déjà pour moins cher. Un module à couverture haute et
`covered` bas est *exactement* la complaisance.

## Lis le rapport JSON, pas la table ASCII

Le reporter `json` écrit `reports/mutation/mutation.json` (`schemaVersion` 1.0) :
chaque `files[<chemin>].mutants[]` porte `id, mutatorName, replacement, status,
static, coveredBy, location`. Statuts : `Killed`, `Survived`, `NoCoverage`,
`Timeout`. Filtrer `status === 'Survived'` donne directement la liste à remonter,
avec `location.start.line` et `replacement`. Scraper la table est inutile et
fragile.

## Câblage (le plugin ne l'installe pas)

Contrairement aux préréglages ESLint / Biome / Stylelint, l'outil de mutation
n'est **pas** vendoré : c'est une dépendance de ton projet. Deux commandes et un
fichier.

```bash
pnpm add -D @stryker-mutator/core @stryker-mutator/vitest-runner
pnpm add -D typescript@5      # voir footgun TypeScript 7 plus bas
```

`stryker.config.json` à la racine :

```json
{
  "testRunner": "vitest",
  "plugins": ["@stryker-mutator/vitest-runner"],
  "mutate": ["src/app/core/<domaine>/**/*.ts", "!src/**/*.spec.ts"],
  "coverageAnalysis": "perTest",
  "reporters": ["progress", "clear-text", "json"]
}
```

Puis reporte la commande dans le champ profil **`Commande de mutation`** — les
agents ne devinent pas une invocation, ils lisent le profil, comme pour
`test`/`lint`/`build`.

`coverageAnalysis: "perTest"` compte : sans lui, la suite entière tourne pour
**chaque** mutant. Adapte `testRunner` et le plugin si tu n'es pas sous Vitest
(`jest-runner`, `karma-runner`).

## Portée — le diff d'abord, et l'axe qui compte n'est pas le fichier

Mutation sur les fichiers **touchés**, jamais sur l'arbre : un run repo-wide se
compte en heures. Ça, c'est acquis.

### Pages et composants : la doctrine sociable change la réponse

Une version antérieure de ce skill disait « commence par la couche pure, muter un
composant produit surtout du bruit ». **Cet argument supposait une suite
mockiste**, où chaque fichier a son spec isolé et rapide. Ce n'est pas la
discipline AAK.

La doctrine `qa` est **sociable** : pas de spec isolé pour un composant
présentationnel (il est couvert par son parent), mocks parcimonieux, `render` de
Testing Library, vrai `Router`, état seedé à la frontière d'I/O. Autrement dit,
**les tests qui couvrent un presenter sont le plus souvent les tests du composant
qui l'utilise.**

Deux conséquences, et elles renversent l'ancienne recommandation :

1. **Restreindre `mutate` à la couche pure ne rend pas chaque mutant moins cher.**
   Le coût d'un run vaut `mutants × temps de la suite couvrante` ; dans une suite
   sociable, la suite couvrante est la même (des tests qui rendent du DOM) que
   l'on mute un presenter ou le composant. On réduit le **nombre** de mutants,
   pas le temps unitaire. L'ancien « la couche pure a des tests rapides » était
   vrai d'une suite qu'AAK déconseille.
2. **Une suite sociable est précisément celle qui *peut* tuer les mutants de
   logique d'un composant.** C'est un argument **pour** muter les composants, pas
   contre. Une suite mockiste, elle, laisserait survivre ces mutants faute de les
   exercer réellement.

### L'axe utile : le type de mutant, pas le chemin du fichier

Ce qui reste vrai, c'est qu'un composant produit des mutants de deux natures très
différentes :

- les mutants de **logique** — `ConditionalExpression`, `EqualityOperator`,
  `ArithmeticOperator`, bornes. Chacun pointe un cas de test manquant ;
- les mutants de **surface** — `StringLiteral` dans un template, `ObjectLiteral`
  de métadonnées de décorateur. Beaucoup n'ont pas de contre-exemple utile.

Ça ne se tranche pas par glob : ça se tranche par type. Stryker le permet —
`mutator.excludedMutations` existe bien dans son schéma (vérifié) :

```json
{ "mutator": { "excludedMutations": ["StringLiteral"] } }
```

**Mesuré** : même sur les 22 lignes de code **pur** du micro-labo AAK,
`StringLiteral` pèse déjà **5 mutants sur 23** (22 %) — et y sont tous tués. Sur
un composant à template inline, cette part ne peut que croître. **De combien : non
mesuré.** Personne n'a muté de composant Angular pour écrire ce skill.

### Ce qu'il faut faire, du coup

**Commence par le diff entier, composants compris.** Regarde ensuite ce que le run
a coûté et ce que les survivants disent :

- survivants de **logique** ⇒ ce sont de vrais trous, quel que soit le fichier ;
- survivants de **surface** en masse ⇒ exclus le mutateur, pas le fichier ;
- run trop long ⇒ **alors** seulement restreins `mutate`, et dis-le dans le
  verdict (une portée réduite est une couverture réduite, pas un score meilleur).

Et **remonte les chiffres** : durée, part de survivants actionnables par type.
C'est ce qui manque pour que ce paragraphe cesse d'être en partie une hypothèse.

**Un signal de conception au passage** : si un composant accumule des mutants de
logique survivants, la dérivation qu'il porte a probablement sa place dans un
presenter — le `code-reviewer` a un check `presenter` exactement pour ce motif.

Même doctrine **delta-aware** que partout : un score faible sur du code que la PR
ne touche pas relève de l'`intake-auditor`, pas de la gate.

## Lire un survivant — un trou nommé, pas une note

L'intérêt de l'outil n'est pas le pourcentage, c'est que **chaque survivant pointe
une ligne et le cas qui manque**. Format observé, directement citable :

```
[Survived] EqualityOperator
src/rest.ts:4:10
-     return restSeconds >= minRest;
+     return restSeconds > minRest;
```

Ce survivant-là dit une chose et une seule : *la borne n'est pas testée*. Remonte
les survivants **utiles** sous cette forme (fichier, ligne, mutateur,
remplacement), pas le chiffre seul.

Un survivant est un trou **sauf s'il est équivalent** : une mutation
sémantiquement identique à l'original (réordonner deux opérations commutatives,
modifier une borne inatteignable) ne *peut pas* être tuée. Les mutants équivalents
existent réellement et leur détection est indécidable en général — c'est pourquoi
aucun score n'atteint 100 %. Ce qui **n'est pas** un argument d'équivalence : « le
test serait coûteux », « ce cas n'arrive pas », « c'est du code défensif ». Ces
trois-là décrivent un trou assumé — trace-les comme tels.

## Anti-gaming

Le score se remonte légitimement par des **assertions comportementales
discriminantes**. Il se remonte illégitimement en assertant des détails
d'implémentation ou en multipliant les mocks — un score haut obtenu ainsi est
**pire** qu'un score bas : il verrouille le refacto en croyant prouver le
comportement. Si un cycle suivant remonte le score par des tests couplés à
l'implémentation, c'est un `Tests notables`, pas une victoire.

## Trois footguns, tous mesurés

Les trois viennent du micro-labo `tests/mutation-lab` du dépôt AAK, pas de la
mémoire. Si un run casse sur l'un des deux premiers, ce n'est pas le diff : trace,
ne compte pas ça comme un échec de la PR.

- **TypeScript 7.** Stryker 9.x plante (`ts.parseConfigFileTextToJson is not a
  function`, à l'étape sandbox, après instrumentation) — épingler `typescript@5`.
- **pnpm.** Stryker ne découvre pas ses propres plugins (`Cannot find TestRunner
  plugin "vitest". In fact, no TestRunner plugins were loaded`) : la résolution
  par défaut ne traverse pas le `node_modules` non-plat. Déclarer le runner —
  `"plugins": ["@stryker-mutator/vitest-runner"]`. Le champ `packageManager` n'y
  change rien.
- **Score non reproductible si la suite contient des tests par propriétés.** Un
  mutant n'est tué que si le générateur tire le cas qui compte. Mesuré : 90,91 %
  ↔ 95,45 % d'un run à l'autre, sur la même suite et le même code. Deux
  conséquences — rapporte le score **avec** la mention « graine figée » ou
  « graine libre », et ne traite **jamais** un écart entre deux runs comme une
  régression du diff sans avoir vérifié ce point d'abord.

## Frontière avec le reste de la discipline

- **vs couverture** — la couverture dit que la ligne a été *exécutée* ; la
  mutation dit qu'elle a été *vérifiée*. Les deux se renforcent, aucune ne
  remplace l'autre.
- **vs échantillonnage qualitatif** (`code-reviewer` § 4bis) — § 4bis cherche à la
  main ce que le score mesure en gros : le test tautologique, le test sans
  assertion, le test qui exerce une lib. Un mutant survivant **sur une ligne
  couverte par un test** est exactement ce signal, en version mécanique.
- **vs tests par propriétés** (skill `angular-property-testing`) — les deux
  mesurent le même angle mort par les deux bouts : la mutation **révèle** les
  trous, la propriété en **bouche des classes entières** d'un coup. Mesuré : trois
  propriétés `fast-check` font passer `covered` de 72,73 % à 90,91 % et les
  survivants de 6 à 2. C'est le meilleur remède connu à un score bas sur une
  couche de dérivation.
