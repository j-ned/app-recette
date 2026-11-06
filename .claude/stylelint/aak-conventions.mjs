// AAK — préréglage Stylelint des conventions CSS *mécanisables*.
//
// Pendant CSS du préréglage ESLint (`../eslint/aak-conventions.mjs`). Source de
// vérité : plugin angular-team. Ce fichier est VENDORÉ dans le dépôt client
// (`.claude/stylelint/aak-conventions.mjs`) par `/aak-sync` et `/aak-init-profile`,
// et RÉÉCRIT à chaque re-sync — exactement comme les agents et le préréglage ESLint.
// Conséquence : une fois le préréglage câblé dans la config Stylelint (action
// unique), toute règle CSS AAK future arrive automatiquement au prochain
// `/aak-sync`, sans rien à reprendre côté client.
//
// Ce préréglage ne porte QUE des conventions déterministes (vérifiables sans
// jugement, sans faux positif) :
//   - couleurs littérales interdites (`color-no-hex` + `color-named`) — toute
//     couleur passe par un token du design system (`var(--color-…)`) ;
//   - unité `px` interdite hors bordures / contours / ombres et breakpoints média
//     (`unit-disallowed-list`) — espacements, tailles et typo passent par rem/em
//     ou un token du DS. L'**unité** est déterministe (px vs rem), à distinguer de
//     la **valeur** (magic number, qui reste du jugement).
// Le tout cf. `angular-expert` § Style. Les conventions de jugement (magic numbers
// — quel nombre est « magique » dépend du DS —, localisation des styles, host vs
// wrapper, `:hover` sous `@media (hover: hover)`) restent dans les prompts
// d'agents : inlintables par un built-in Stylelint sans faux positifs.
//
// Câblage (Stylelint 16+, config plate `.mjs`/`.cjs` ou `.stylelintrc.json`) — le
// préréglage se consomme via `extends`, comme n'importe quelle config partageable :
//
//   // stylelint.config.mjs
//   export default {
//     extends: [
//       // …ta config (stylelint-config-standard, stylelint-config-standard-scss…)…
//       './.claude/stylelint/aak-conventions.mjs',
//     ],
//   };
//
// ⚠️ Footgun d'ordre : Stylelint fusionne les configs `extends` dans l'ordre, la
// DERNIÈRE déclaration d'une règle gagne. Place `aak-conventions.mjs` de façon à
// ce qu'une règle `color-no-hex`/`color-named` de ta propre config ne l'écrase pas
// involontairement (ou, si tu la redéfinis exprès, assume-le). Les commandes
// `/aak-sync` et `/aak-init-profile` insèrent l'entrée en fin d'`extends`.
//
// Pré-requis : Stylelint installé côté client (comme ESLint pour l'autre
// préréglage). Sans Stylelint, il n'y a rien à câbler — les commandes le signalent
// dans leur rapport plutôt que de forcer.

/** @type {import('stylelint').Config} */
export default {
  rules: {
    // Couleur en dur (hex) interdite dans les composants — passe par un token DS.
    'color-no-hex': [
      true,
      {
        message:
          'Couleur hexadécimale en dur interdite — passe par un token du design ' +
          'system (var(--color-…)). Pas de couleur littérale dans un composant. ' +
          '(Convention AAK angular-expert § Style.)',
      },
    ],
    // Couleur nommée (red, blue, tomato…) interdite — même règle. Les mots-clés
    // non-couleur (transparent, currentColor, inherit, initial, unset) restent OK.
    'color-named': [
      'never',
      {
        message:
          'Couleur nommée en dur interdite — passe par un token du design system ' +
          '(var(--color-…)). (Convention AAK angular-expert § Style.)',
      },
    ],
    // px interdit SAUF sur les bordures / contours / ombres (hairlines 1px, etc.)
    // et dans les breakpoints média (usage standard). Partout ailleurs (espacements,
    // tailles, typo) → rem/em ou token du DS. Le `0` unitless n'est pas concerné.
    'unit-disallowed-list': [
      ['px'],
      {
        ignoreProperties: {
          // /^border/ couvre border, border-width, border-*-width ET border-radius.
          px: ['/^border/', 'outline', 'outline-width', 'box-shadow', 'text-shadow'],
        },
        ignoreMediaFeatureNames: {
          // min-width, max-width, min-height, max-height, width, height.
          px: ['/width$/', '/height$/'],
        },
        message:
          'Unité px interdite ici — réserve px aux bordures / contours / ombres et ' +
          'aux breakpoints média ; ailleurs (espacements, tailles, typo) passe par ' +
          'rem/em ou un token du DS. (Convention AAK angular-expert § Style.)',
      },
    ],
  },
};
