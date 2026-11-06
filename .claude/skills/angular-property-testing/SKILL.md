---
name: angular-property-testing
description: Tester une couche de dérivation pure par propriétés (fast-check) plutôt que par cas nominaux — presenters, fonctions de mapping état→affichage, `computed()` non triviaux, parsers/formatteurs, réducteurs. Déclencher quand un test énumère 5+ cas d'entrée de la même fonction, quand un invariant se formule en une phrase (« la sortie est toujours triée », « parser puis formatter rend l'original »), quand un score de mutation reste bas malgré une couverture haute, ou dès qu'on hésite sur ce qui mérite une propriété plutôt qu'un `it.each`. Couvre le choix des propriétés (round-trip, idempotence, invariance, oracle simplifié, bornes), la frontière avec les tests par l'exemple, et les footguns — propriété qui réimplémente le code sous test, propriété qui contraint la forme mais pas la valeur (mutant survivant mesuré), générateur qui ne produit jamais le cas intéressant, échec non reproductible en CI, shrinking mal exploité.
---

# Tester par propriétés — la couche de dérivation pure

> **Périmètre.** Ce skill porte la **doctrine AAK** : quoi mérite une propriété,
> comment la formuler, où s'arrête l'exercice. Pas le manuel d'API de
> `fast-check`. Ici : la décision que la doc ne tranche pas, et les footguns qui
> produisent des suites vertes qui ne prouvent rien.

## Porte de décision (avant d'écrire quoi que ce soit)

Le test par propriétés n'est **pas** un remplacement général des tests par
l'exemple. Il s'applique à une cible précise : une **fonction pure**, dont le
contrat se formule comme un **invariant vrai sur tout un domaine d'entrées**.

**Cible légitime** — la couche que la doctrine AAK isole déjà du DOM :

- un **presenter** (dérivation sortie du composant, sans dépendance DOM) ;
- une **fonction de mapping** état → affichage ;
- un `computed()` non trivial extrait en fonction pure ;
- un **parser / formatteur / sérialiseur** ;
- un **réducteur** d'événements en état.

**Hors cible** — n'y va pas :

- tout ce qui touche le **DOM, le routing, l'I/O, le temps** : la valeur est dans
  l'intégration réelle, pas dans un générateur ;
- un **comportement métier spécifique** (« un utilisateur premium voit le badge ») :
  c'est un cas nommé, pas un invariant. Un `it` explicite le dit mieux ;
- une fonction **triviale** (un `getter`, un `map` d'une ligne) : la propriété
  coûtera plus qu'elle ne rapporte.

**Signal de déclenchement le plus fiable** : un `it.each` qui grossit. Cinq jeux
de données pour la même fonction, c'est une propriété qui n'a pas été nommée.
Deuxième signal : un **score de mutation bas malgré une couverture haute** sur un
module de dérivation (cf. `code-reviewer` § 1.7) — les cas nominaux exécutent le
code sans le contraindre.

## Les cinq formes de propriété qui paient

Ne cherche pas « une propriété » dans l'abstrait. Passe la fonction au crible de
ces cinq formes ; celles qui s'appliquent sont tes propriétés.

| Forme | Question | Exemple |
| --- | --- | --- |
| **Round-trip** | `décoder(encoder(x)) === x` ? | parse ↔ format, sérialisation d'un filtre d'URL |
| **Idempotence** | `f(f(x)) === f(x)` ? | normalisation, tri, déduplication, application d'un patch d'état |
| **Invariance** | quelle propriété de l'entrée survit ? | la longueur après un tri ; l'ensemble des ids après un regroupement ; la somme après une répartition |
| **Oracle simplifié** | une implémentation naïve et lente donne-t-elle le même résultat ? | dérivation optimisée vs `filter().map()` direct |
| **Bornes** | la sortie reste-t-elle dans son domaine, **quelle que soit** l'entrée ? | un pourcentage dans `[0, 100]` ; une durée jamais négative ; un état toujours dans l'union déclarée |

La **borne** est la plus sous-estimée et la moins chère : elle attrape les
divisions par zéro, les `NaN`, les débordements de tolérance et les états
impossibles, sans que tu aies à prévoir le cas.

## Footguns (les cinq qui coûtent vraiment)

- **La propriété réimplémente le code sous test.** Le piège central. Écrire
  `expect(total(items)).toBe(items.reduce((a, i) => a + i.price, 0))` ne teste
  rien : c'est la même logique des deux côtés, et **le même bug passe deux fois**.
  Une propriété valide s'appuie sur une **relation** (round-trip, invariant,
  borne) ou sur un **oracle indépendant** — jamais sur une copie de
  l'implémentation. Test de tri : *si je change l'implémentation pour une autre
  correcte, ma propriété tient-elle encore ?* Non ⇒ tu as recopié le code.
- **Le générateur ne produit jamais le cas intéressant.** Footgun **mesuré**.
  Un générateur par défaut sort surtout des instances banales ; le cas limite
  (liste vide, dates égales, chaîne unicode, nombre à la borne) peut n'apparaître
  presque jamais. Observé au labo : la propriété
  `expect(canStartSet(rest, min)).toBe(rest >= min)`, avec deux entiers
  indépendants dans `[0, 600]`, **laisse survivre le mutant `>=` → `>`** — les
  deux formes ne diffèrent que sur `rest === min`, que le générateur produit une
  fois sur trois environ. La propriété a l'air de couvrir la borne ; elle ne la
  couvre qu'au hasard. Contraindre explicitement le générateur sur la zone limite
  (générer `min` puis un décalage dans `{-1, 0, +1}`), ou garder un `it` nommé
  pour la borne. **Une propriété ne remplace pas un cas de régression connu** :
  un bug déjà rencontré mérite son test par l'exemple, nominatif et rapide.
- **Résultat non reproductible — l'échec, mais aussi le succès.** Une propriété
  qui casse une fois sur cent en CI, sans graine consignée, est un flake — et la
  doctrine `code-reviewer` § 4 traite un flake CI comme bloquant, pas comme du
  bruit. Le versant moins évident, **mesuré** : le *score de mutation* d'une
  suite à propriétés bouge lui aussi d'un run à l'autre (90,91 % ↔ 95,45 % sur 6
  runs au labo), parce qu'un mutant n'est tué que si le générateur tire le bon
  cas. **Un score cité sans graine figée est le run chanceux.** Fixe la graine, et
  quand un échec tombe, **transforme le contre-exemple réduit en `it` nommé**
  avant de corriger : la régression garde alors un test rapide et déterministe.
- **La propriété contraint la forme, pas la valeur.** Footgun **mesuré**, pas
  supposé. Une propriété comme `expect(formatRest(s)).toMatch(/^\d+:[0-5]\d$/)`
  vérifie que la sortie *ressemble* à `m:ss` — elle ne dit rien de la **valeur**
  des minutes. Résultat observé : le mutant `Math.floor(seconds / 60)` →
  `seconds * 60` **survit**, parce que le produit reste une suite de chiffres. Une
  propriété de forme est utile (elle attrape les sorties malformées) mais elle ne
  remplace pas une propriété de **valeur** — ancre au moins un invariant
  arithmétique (`formatRest(90)` commence par `1:`, ou `total === somme × poids`).
  Test de tri : *quel mutant ma propriété laisserait-elle vivre ?*
- **Ignorer le shrinking.** L'intérêt principal de l'outil n'est pas de générer
  mille cas, c'est de **réduire** un échec à son plus petit contre-exemple. Un
  contre-exemple réduit est presque toujours lisible et pointe la cause. Ne le
  jette pas au profit d'un débogage à l'aveugle.

## Frontière avec le reste de la discipline

- **vs `it.each`** — `it.each` énumère des cas **choisis** (chacun nommé au
  runner, cf. conventions de test) ; la propriété quantifie sur un **domaine**.
  Les deux coexistent : les cas nommés documentent l'intention et les
  régressions, la propriété couvre l'espace.
- **vs builders** — les générateurs ne remplacent **pas** les builders du
  glossaire domaine. Un générateur produit des entrées d'exploration ; un builder
  produit une fixture lisible et valide au regard des schémas. Construis le
  générateur **au-dessus** du builder plutôt qu'à côté, pour ne pas dupliquer les
  défauts valides.
- **vs score de mutation** (`code-reviewer` § 1.7) — les deux mesurent le même
  angle mort (la *complaisance*) par les deux bouts : la mutation **révèle** les
  trous, la propriété en **bouche des classes entières** d'un coup.

  **Mesuré** (micro-labo `tests/mutation-lab` du dépôt AAK, 4 fonctions pures,
  23 mutants, **graine figée**) : sur une suite volontairement faible, **trois**
  propriétés `fast-check` font passer le score `covered` de **72,73 % à 90,91 %**
  et les survivants de **6 à 2**, sans allonger le run (6 s → 5 s). Quatre
  survivants sur six tués par trois propriétés — c'est le meilleur remède connu à
  un score bas sur une couche de dérivation.

  **Corollaire mesuré, et contre-intuitif** : sans graine figée, ce même score
  oscille entre **90,91 % et 95,45 %** d'un run à l'autre (6 runs). Un score de
  mutation calculé sur une suite à générateur aléatoire **n'est pas une mesure**
  tant que la graine n'est pas fixée — et le chiffre qu'on retient par défaut est
  le run chanceux.
- **vs `qa` §  Discriminance** — une propriété est discriminante par
  construction : elle échoue dès que la relation cesse d'être vraie. C'est
  précisément ce que la doctrine demande.

## Câblage

Convention **opt-in** : champ profil `Property-based` (lib + portée). `off` ou
muet ⇒ n'en introduis pas de toi-même ; reste sur `it.each` et signale à la
session principale si tu penses que la couche le mériterait. La lib usuelle en
TS est `fast-check` ; le profil fait foi.

Place les propriétés **avec** les tests unitaires de la couche pure (pas un
répertoire à part) : ce sont des tests de la même unité, sous un `describe`
distinct — le lecteur voit les cas nommés et l'espace couvert au même endroit.
