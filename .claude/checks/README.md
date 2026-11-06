# AAK — checks mécaniques et contrat de spec

Pendant **exécutable** des auto-checks que les contrats d'agents prescrivaient
en prose. Un `grep` écrit dans un prompt est probabiliste — il suppose que
l'agent y a pensé, l'a tapé juste, et a lu tout l'output. Le même `grep` dans un
script est déterministe.

Les agents l'appellent eux-mêmes (`code-reviewer` § 1.1, `intake-auditor`
§ II bis). **Rien à câbler** : il ne s'insère dans aucune config du projet,
contrairement aux préréglages ESLint / Biome / Stylelint.

## Usage

```bash
# Gate de PR — les fichiers du diff
.claude/checks/aak-checks.sh --diff main...HEAD

# Audit — un arbre entier
.claude/checks/aak-checks.sh --scope src/app/features/checkout

# Sites d'appel d'un symbole (indirection spéculative)
.claude/checks/aak-checks.sh symbol-usage MonSymboleExporté
```

Exit : `0` aucun hit · `1` au moins un hit · `2` erreur d'usage.

## Options — les valeurs du profil

Le script **ne lit pas** `.claude/project-profile.md` (markdown libre, parsing
fragile) : les paramètres se passent en option. Sans option, il applique le
**défaut universel** et le **dit** dans son `== Résumé ==` — c'est la trace
« profil absent » que les contrats exigent.

| Option | Champ de profil correspondant | Défaut |
| --- | --- | --- |
| `--src <dirs>` | racines de source | `src` |
| `--page-suffix <suffixe>` | Pages de feature | `-page.ts` |
| `--archaeology <regex>` | Pattern grep d'archéologie | `ADR-[0-9]\|spec [0-9]{3}\|§ ?[A-Z]\|ajouté pour\|/\*\*` |
| `--loc <n>` | Seuils d'altitude composant | `250` |
| `--template-lines <n>` | Seuils d'altitude composant | `150` |
| `--deps <n>` | Seuils d'altitude composant | `6` |
| `--state-holders <regex>` | naming store/facade | `store\|facade` |
| `--zoneless` | Régime zone | inactif |
| `--immutability` | Immutabilité | inactif (opt-in) |

## Checks

| Id | Ce qu'il constate | Statut |
| --- | --- | --- |
| `export-default` | `export default` hors page routée | bloquant |
| `effect-nu` | `effect()` appelé nu dans un constructeur | bloquant |
| `zoneless-helpers` | `fakeAsync`/`waitForAsync`/`flushMicrotasks` en spec sur projet zoneless | bloquant |
| `archeologie` | réf ADR/§/n° spec dans les commentaires ; **+ déclencheur de surface systémique** (≥ 3 fichiers) | bloquant |
| `tests-interdits` | `it.only`/`skip`/`todo`, snapshot, `fireEvent`, `getByTestId`, boucle générant des `it` | bloquant |
| `securite` | `console.log` résiduel, `innerHTML`, `bypassSecurityTrust*` | bloquant |
| `cross-platform` | `@capacitor/*`, Electron, Tauri importés dans un composant | bloquant |
| `immutabilite` | writable **exposé** par un détenteur d'état, mutation en place | bloquant (opt-in) |
| `alias-nu` | `type X = string \| number \| boolean` sans branding | bloquant |
| `altitude` | composant au-dessus des seuils LOC / template / deps | **advisory** |
| `presenter` | dérivation non triviale mêlée à l'interaction DOM | **advisory** |
| `irreversible` | état persistant détruit ou migré (`deleteDatabase`, `clear()`/`removeItem` de storage, callback de migration, `*_VERSION`) — ce qu'un `git revert` ne défait pas | **advisory** |

## Ce que le script ne fait pas

- **Il ne juge pas.** Un hit est un constat. Le tri, la levée motivée et le
  verdict restent à l'agent — la doctrine « rationalisation interdite »
  s'applique à son rapport comme à un grep manuel.
- **Il n'est pas delta-aware.** En mode `--diff` il ne lit que les fichiers
  touchés, mais il ne sait pas si le diff *aggrave* ou hérite. C'est à
  `code-reviewer` de ne retenir que ce que la PR introduit.
- **Il ne connaît pas le manifeste figé** d'un audit scopé : sur un
  scope-chemin, filtrer ses hits sur IN-FEATURE ∪ DEPS-DIRECTES.
- **Il ne remplace pas le linter.** Les préréglages ESLint / Biome / Stylelint
  restent la première ligne ; ce script porte ce qui ne se code pas en règle de
  lint (seuils, coïncidences, motifs de diff).

## Portabilité

bash 3.2 (macOS) et BSD grep : ni `mapfile`, ni `grep -P`. Testé en CI du dépôt
AAK contre deux corpus — l'un de violations plantées (chaque check doit
rougir), l'autre de code conforme (aucun check ne doit rougir).

**Un corpus propre de laboratoire ne suffit pas.** Il est écrit par la même main
que le checker : il ne contient que du code conforme *tel qu'on l'imagine*. Le
premier passage sur un vrai dépôt Angular (317 fichiers) a sorti **64 hits, dont
41 d'une seule règle et aucun vrai** — une heuristique de proximité qui prenait
toute boucle écrite dans un test pour une boucle génératrice de `it` (corrigée,
cas figé dans les deux corpus). Passer le checker sur du code qu'on n'a pas écrit
pour lui reste la seule mesure honnête de son taux de faux positifs.

---

# `aak-spec-lint.sh` — le contrat de spec (handoff entre agents)

La spec est le blackboard partagé : `architect` y pose `## Plan technique`
(dont la sous-section `### Tranches`), `qa` un bloc `### Tranche <n>` par tranche
dans `## Plan de test`, `angular-expert` `## Journal des tranches` puis
`## Verify`, `code-reviewer` `## Review code`. Chaque agent **lit ce que le
précédent a écrit** — mais rien ne vérifiait la **forme** de ce qui est transmis.
Dans une chaîne multi-agents, le point de fragilité n'est pas chaque agent pris
isolément : c'est le handoff.
Une section incomplète ne casse rien tout de suite ; elle se paye un étage plus
loin, quand l'agent suivant travaille sur un contrat troué.

```bash
.claude/checks/aak-spec-lint.sh specs/042-profil.md
.claude/checks/aak-spec-lint.sh specs/042-profil.md --require '## Plan technique'
```

Le script valide la **forme des sections présentes**, jamais leur présence : une
spec en cours de cycle manque légitimement les sections à venir. `--require`
sert au contrôle de prérequis à un handoff.

| Section présente | Ce qui est exigé |
| --- | --- |
| `## Plan de test` | une preuve RED chiffrée (`X failed / Y total`) **par bloc `### Tranche <n>`** ; **`0 failed` est refusé** — un test qui passe n'exerce rien. Sans bloc de tranche (changement mono-comportement, tranche unique assumée) : contrôle global, comme avant le découpage |
| `## Journal des tranches` | une ligne par tranche franchie, portant **GREEN** et le **refactor statué** — `refactor : aucun` compris. L'omission est refusée : le 3ᵉ temps du cycle est celui que tout le monde saute, une ligne muette ne dit pas « rien à faire » mais « pas regardé » |
| *(les deux)* | une **tranche corrective** issue d'une revue se numérote `bis` (`### Tranche 4bis — corrective : …`) et passe les mêmes garde-fous, sans exception : preuve RED chiffrée et ligne de journal |
| `## Verify` | les 4 éléments : steps, verdict `PASS`, capture, console statuée (ou `N/A` avec type d'exception) |
| `## Review code` | les 11 lignes du verdict ; verdict typé ; **jamais d'`APPROVED` si la preuve de verify runtime n'est ni ✅ ni N/A** ; `REJECTED` accompagné de points à corriger |
| `## Intake audit` | légende des catégories, constats, synthèse, priorités, section anti-pattern-matching |

# `aak-spec-guard.sh` — le hook qui l'exécute

Un script qu'il faut penser à lancer est une supplique de plus. Le hook
`PostToolUse` le lance à **chaque écriture de spec** : violation ⇒ la main
revient à l'agent avec le détail, avant que l'étage suivant n'hérite du trou.

**Il valide l'artefact, pas l'acteur.** Le payload d'un hook porte
`session_id`, `transcript_path`, `cwd`, `hook_event_name`, `permission_mode`,
`tool_name`, `tool_input` — mais **aucun champ identifiant le sous-agent
courant**. Écrire « si c'est `qa`, alors… » supposerait de parser le transcript,
fragile et dépendant de la version. La spec, elle, se vérifie sans savoir de qui
elle vient — et c'est de toute façon le contrat qui compte.

Câblage (proposé par `/aak-sync`), dans `.claude/settings.json` :

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Write|Edit",
        "hooks": [
          { "type": "command", "command": "$CLAUDE_PROJECT_DIR/.claude/hooks/aak-spec-guard.sh" }
        ]
      }
    ]
  }
}
```

**Fail-open assumé** : payload illisible, `jq` absent (un repli `sed` prend le
relais), spec-lint non exécutable ou fichier hors specs ⇒ le hook s'abstient.
Un hook qui piège une session sur un défaut d'outillage coûte plus qu'il ne
rapporte ; les défauts d'outillage se disent sur stderr.

Le répertoire de specs reconnu est `specs/` ; surchargeable via
`AAK_SPEC_PATH_PATTERN` (motif ERE). Si le hook ne se déclenche pas après
câblage, remplacer `$CLAUDE_PROJECT_DIR` par le chemin absolu du dépôt — la
substitution de cette variable dépend de la version de Claude Code.

---

# `aak-escape-rate.sh` — gagner le droit de relire moins

« Je ne relis presque plus le code produit » s'**atteint**, ne se décrète pas.
Ce script tient la mesure qui autorise à monter d'un palier : combien de défauts
ont franchi la gate, sur combien de PR.

```bash
.claude/checks/aak-escape-rate.sh --pr-total 50 [--seuil 5] [--journal <f>]
```

Journal `.claude/aak-escapes.tsv`, colonnes séparées par des tabulations :

| colonne | valeurs |
| --- | --- |
| `date` | `AAAA-MM-JJ` |
| `ref` | PR, commit ou ticket |
| `severite` | `bloquant` · `majeur` · `mineur` |
| `mecanisable` | `oui` · `non` |
| `action` | la couverture ajoutée, ou `aucune` |

Le script refuse de monter de palier tant qu'un échappé **bloquant** figure au
journal, et signale tout échappé **mécanisable resté sans action** : une leçon
non capitalisée garantit que le même défaut repassera. L'échelle des paliers et
la discipline d'échantillonnage sont dans le README du plugin.

---

# `hooks/aak-metrics.sh` — collecte terrain

Journalise chaque verdict de gate dans `.claude/.aak-metrics.jsonl` (une ligne
JSON par verdict : horodatage, spec, verdict, nombre de points, état des gates,
checks mécaniques, preuve de verify, score de mutation).

**Écrit par le hook, jamais par l'agent.** Un agent à qui l'on demande de
journaliser ses propres métriques produit du **déclaratif** : il journalise
quand il y pense, ce qu'il croit avoir fait. Le hook lit l'artefact réellement
écrit — c'est la différence entre une statistique et une intention.

**À quoi ça sert.** Le corpus d'eval mesure la gate sur des cas figés ; il ne dit
rien de l'usage réel. Une seule question ici : **quelles règles se déclenchent
vraiment ?** Une règle qui ne fire jamais sur des mois est une candidate à
l'ablation — sans ce journal, on ne le saura jamais.

**Ce que ce n'est pas.** Pas de la télémétrie : le fichier reste dans le dépôt,
personne ne le remonte. Pas non plus une mesure de qualité — un verdict n'est
pas une vérité terrain. La vérité terrain, ce sont les **échappés**
(`aak-escape-rate.sh`), qui eux exigent un humain.

Ne bloque **jamais** (exit 0 systématique) : une collecte de métriques qui casse
une session serait une inversion complète du rapport coût/bénéfice.
