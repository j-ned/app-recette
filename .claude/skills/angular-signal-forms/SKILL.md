---
name: angular-signal-forms
description: Doctrine et footguns Signal Forms Angular (stable en v22, `@angular/forms/signals`) — quand préférer Signal Forms à Reactive/Template forms, validation au bord du formulaire, binding `[formRoot]`/`[formField]`, soumission (`submission.action` + `[formRoot]`, ou `submit()`), erreurs serveur rattachées au champ, migration progressive depuis Reactive Forms (`compatForm`/`SignalFormControl`), contrôles personnalisés (`FormValueControl`), et tests d'un formulaire signals. Déclencher quand on implémente ou teste un formulaire (saisie utilisateur, validation, soumission), qu'on migre un Reactive Form, ou qu'on hésite entre Signal Forms / Reactive Forms / `ngModel`. Couvre les footguns associés (collision d'attributs `[formField]`, appel `()` du champ, action de soumission non-async, `(submit)` + `preventDefault` bricolé au lieu de `[formRoot]`, erreur serveur dans un signal à côté, défauts `null`, validation au bord vs validation de modèle HTTP, `touched` en `model` sur un contrôle custom pré-v22).
---

# Angular Signal Forms — doctrine & footguns

Référence ciblée pour les formulaires en **Angular 22+**, où **Signal Forms est
stable** (`@angular/forms/signals`). Code signals : `form()`, schéma de validation,
`[formRoot]`, `[formField]`, `submission.action` / `submit()`.

> **Périmètre.** Ce skill porte la **doctrine AAK** (quoi préférer, où valider,
> comment tester) et les **footguns vécus** — pas le tutoriel d'API exhaustif. La
> liste complète des validateurs et l'API détaillée vivent dans la doc officielle
> Angular (et le skill officiel `angular-developer`). Ici : les décisions et les
> pièges que cette doc ne tranche pas pour toi.

---

## Doctrine — Signal Forms d'abord

Sur un projet **Angular 22+**, un formulaire neuf se fait en **Signal Forms**. Le
modèle est un `signal`, la validation est déclarative, et tout l'état (`valid`,
`errors`, `touched`, `dirty`, `pending`) est exposé en signals — cohérent avec le
reste de la stack (signals d'abord, `OnPush` par défaut en v22, zoneless).

| Forme | Quand | Statut AAK |
| --- | --- | --- |
| **Signal Forms** | tout formulaire neuf en v22+ | **défaut** |
| **Reactive Forms** | code legacy pas encore migré ; lib tierce qui n'expose que `ControlValueAccessor`/Reactive | toléré, à migrer (pont officiel : Pattern D) |
| **Template-driven (`ngModel`)** | — | **interdit** (même posture que `*ngIf` : l'ancien monde) |

Ne mélange pas les deux mondes **à la main** dans un même formulaire. Migrer un
Reactive Form vers Signal Forms est un **changement de forme assumé** ; quand il
doit se faire par morceaux, il passe par le **pont officiel** (Pattern D), pas par
une synchronisation bricolée entre un `FormGroup` et un `signal`.

---

## Pattern A — créer le formulaire et valider **au bord de la saisie**

Le modèle est un `signal` avec des **défauts non-`null`** (`''`, `0`, `[]`) — un
`null` casse le typage des validateurs et le binding.

```ts
import { Component, signal, inject } from '@angular/core';
import { form, FormRoot, FormField, required, email, minLength } from '@angular/forms/signals';

@Component({
  selector: 'app-signup-form',
  imports: [FormRoot, FormField],
  template: `
    <form [formRoot]="signupForm">
      <input [formField]="signupForm.email" />
      <input type="password" [formField]="signupForm.password" />
      <button type="submit" [disabled]="signupForm().submitting()">Créer le compte</button>
    </form>
  `,
})
export class SignupForm {
  private readonly api = inject(SignupGateway);

  protected readonly model = signal({ email: '', password: '' });

  protected readonly signupForm = form(
    this.model,
    (path) => {
      required(path.email, { message: 'Email requis' });
      email(path.email);
      minLength(path.password, 12, { message: '12 caractères minimum' });
    },
    { submission: { action: async (f) => { /* cf. Pattern C */ } } },
  );
}
```

(`changeDetection` omis : `OnPush` est le défaut en v22 — l'écrire ou non suit le
champ profil « détection par défaut », cf. `angular-expert`.)

**Validation au bord ≠ validation de modèle HTTP.** Les validateurs Signal Forms
gardent **l'entrée utilisateur** (forme du champ, requis, format). Ils **ne
remplacent pas** la validation runtime aux frontières réseau/storage
(`angular-expert` § Modèles de données : réponses HTTP, lectures de storage). Un
`POST` validé côté form peut quand même renvoyer une réponse à re-valider avec la
lib de schéma du profil. Deux barrières distinctes, ne les confonds pas.

**Schéma de vérité unique.** Si le profil dérive ses modèles d'un schéma
(`z.infer<typeof Schema>`, point de vérité unique), garde ce schéma comme source
du **type** du modèle de formulaire **et** branche ses contraintes via
**`validateStandardSchema(path, …)`** (Standard Schema : Zod, Valibot… — la
fabrique peut renvoyer un schéma différent selon un signal, p. ex. strict/lenient).
Ne recopie pas les règles du schéma en validateurs Signal Forms : deux jeux de
règles en double maintenance divergeront.

**Validateurs et comportements à connaître (v22)** — pour ne pas les réécrire à la
main : `minDate`/`maxDate` ; `validateAsync`/`validateHttp` avec option
`debounce` ; `debounce(path, ms | 'blur')` pour retarder la synchronisation du
modèle ; `disabled`/`readonly`/`hidden` avec `when` (booléen ou raison en texte —
`hidden(path)` sans `when` depuis 22.2) ; `getError()` pour lire une erreur
typée sans fouiller `errors()`. Signatures exactes → doc de la version installée.

---

## Pattern B — binding `[formField]` et lecture d'état

`[formField]` **possède** l'élément : il pilote `value`, `disabled`, `readonly`,
`min`, `max`. **Footgun central** : ne pose **aucun** de ces attributs en parallèle
sur le même élément — tu crées deux sources de vérité qui se battent.

```html
<!-- ❌ collision : min/max/disabled posés à la main ET par [formField] -->
<input [formField]="form.age" min="18" max="100" [disabled]="busy()" />

<!-- ✅ tout passe par le schéma (min/max) et l'état du champ (disabled) -->
<input [formField]="form.age" />
```

Les contraintes `min`/`max`/`disabled`/`hidden`/`readonly` se déclarent dans le
**schéma** (`min(path.age, 18)`, `disabled(path.x, { when })`), pas sur le DOM.

**Lire l'état = appeler le champ comme une fonction.** Le footgun le plus fréquent :

```ts
form.email().errors()   // ✅ champ appelé, puis le signal d'erreurs
form().invalid()        // ✅ état de la racine du formulaire
form.email.errors()     // ❌ erreur : il manque l'appel du champ
form.invalid()          // ❌ idem sur la racine
form.items.length       // ✅ exception : longueur de tableau = accès structurel, sans ()
```

---

## Pattern C — soumission : `submission.action` + `[formRoot]`

La forme par défaut v22 : l'action se déclare **dans `form()`**
(`{ submission: { action } }`) et `<form [formRoot]="…">` fait le reste — il pose
`novalidate` (la validation native du navigateur ne double pas celle du schéma),
appelle `preventDefault()` et déclenche `submit()`. Plus de
`(submit)="…; $event.preventDefault()"` écrit à la main.

L'action **doit être `async`**. La soumission marque tous les champs `touched`
(révèle les erreurs), n'exécute l'action que si le formulaire est valide (option
`ignoreValidators` : `'pending'` par défaut), et expose **`submitting()`** pendant
l'action (`pending()`, lui, concerne la validation **async**).

**Erreurs serveur = valeur de retour de l'action**, rattachée au champ via
`fieldTree` — jamais un signal d'erreur bricolé à côté :

```ts
{ submission: { action: async (f) => {
  const result = await this.api.create(this.model());
  if (result.kind === 'email-taken') {
    return { kind: 'taken', message: 'Email déjà utilisé', fieldTree: f.email };
  }
  return undefined; // succès
} } }
```

Sans `fieldTree`, l'erreur se pose sur la racine (erreur globale du formulaire) ;
plusieurs erreurs ⇒ tableau. Hors `<form>` (bouton isolé, raccourci clavier),
`await submit(this.signupForm)` utilise la même action ; `submit(form, action)`
reste accepté pour une action ponctuelle.

Le bouton submit se désactive sur `form().submitting()` (et, si l'UX le veut,
`form().invalid()`) — **pas** via un `[disabled]` posé sur un `[formField]`
(cf. Pattern B).

---

## Pattern D — migration progressive & contrôles personnalisés

- **Pont Reactive ↔ Signal Forms** : `compatForm()` et `SignalFormControl`
  permettent de faire cohabiter un formulaire Reactive existant et des champs Signal
  Forms pendant une migration **par morceaux** ; `ngNoCva` coupe l'interop
  `ControlValueAccessor` sur un champ. C'est le **seul** mélange légitime — un
  `valueChanges.subscribe(v => model.set(v))` maison ne l'est pas. Signatures →
  doc de la version installée.
- **Contrôle personnalisé** (`FormValueControl`) : il expose `value` en `model()`
  et, **depuis v22**, `touched` en **`input()`** + une sortie **`touch()`** (et non
  plus un `model` `touched`). Un contrôle écrit en 21 casse à la montée de version
  — c'est un changement cassant, pas un détail.
- **Classes CSS d'état** (`ng-valid`, `ng-touched`… pour un DS existant) :
  `provideSignalFormsConfig()` avec l'option de compat `NG_STATUS_CLASSES`, pas des
  `[class.x]` recopiés sur chaque champ.

---

## Footguns critiques

- **🔴 Collision d'attributs `[formField]`.** Jamais `min`/`max`/`value`/`[value]`/
  `[disabled]`/`[readonly]` sur un élément déjà porté par `[formField]` : le champ
  les possède, le double pilotage produit des états incohérents invisibles aux
  tests qui n'asservissent que « le champ s'affiche ».
- **🔴 Modèle initialisé à `null`.** Défauts non-`null` obligatoires (`''`, `0`,
  `[]`). Un `null` casse le typage des paths du schéma et le binding.
- **🟡 Champ non appelé.** `form.x().valid()`, pas `form.x.valid()` ; racine =
  `form().valid()`. Erreur de compilation au mieux, signal jamais lu au pire.
- **🟡 Action de soumission non-async.** `action: async (f) => {…}` — une action
  synchrone casse le cycle de soumission (`submitting`, erreurs serveur).
- **🟡 `(submit)` + `$event.preventDefault()` écrit à la main** au lieu de
  `[formRoot]` : la validation native du navigateur double celle du schéma (pas de
  `novalidate`), et l'action court-circuite le flux `submit()`.
- **🟡 Erreur serveur dans un signal à côté** (`serverError = signal('')`) au lieu du
  retour de l'action avec `fieldTree` : l'erreur n'est ni rattachée au champ, ni
  effacée par le cycle du formulaire.
- **🟡 Mélange Reactive + Signal Forms bricolé** : synchro manuelle entre un
  `FormGroup` et un `signal`. Un monde par formulaire, ou le pont officiel
  (`compatForm`/`SignalFormControl`) pour une migration par morceaux.
- **🟡 Contrôle custom pré-v22** : `touched = model<boolean>()` sur un
  `FormValueControl` — en v22, `touched` est un `input()` + sortie `touch()`.
- **🟡 Validation du form prise pour validation de modèle.** Le schéma Signal Forms
  garde l'entrée utilisateur ; il ne dispense pas de re-valider les réponses HTTP
  au bord réseau avec la lib du profil.

---

## Tests (cf. conventions `qa`)

- **Construis le modèle via le builder du domaine, jamais un littéral d'objet.**
  L'invariant builder de `qa` vaut ici : le modèle qui alimente `form(...)` passe
  par son builder/factory, y compris pour une construction unique. Un littéral
  n'est légitime que comme **valeur attendue** d'une assertion, jamais comme
  **entrée sous test**.
- **Teste le comportement de validation, pas l'arrivée.** Pilote le `signal` du
  modèle (ou la saisie via Angular Testing Library) puis asserte
  `form.x().errors()` / `form().valid()`. Couvre au moins : champ requis manquant,
  format invalide (email/pattern), et le **passage à valide** quand l'entrée est
  corrigée.
- **Teste la soumission des deux côtés.** Form invalide ⇒ `submit()` n'appelle pas
  la gateway et révèle les erreurs (`touched`). Form valide ⇒ la gateway est
  appelée **une fois** avec le modèle attendu. Spy sur la gateway injectée, pas sur
  un détail interne du form.
- **Validation async / erreurs serveur** : couvre `pending()` pendant une
  validation async, `submitting()` pendant l'action, et le mapping d'une erreur
  serveur (retour de l'action) vers le champ concerné (`form.email().errors()`) — un test
  vert sur la seule soumission heureuse laisse passer le cas d'échec réel.
