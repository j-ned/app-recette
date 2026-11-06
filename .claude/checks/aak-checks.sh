#!/usr/bin/env bash
# AAK — checks mécaniques des conventions (pendant exécutable des auto-checks).
#
# Les contrats d'agents prescrivaient ces vérifications en prose (« Auto-check :
# grep -rn … »). Une instruction de grep est PROBABILISTE : elle suppose que
# l'agent y a pensé, l'a tapée juste, et a lu tout l'output. Le même grep dans un
# script est DÉTERMINISTE. Ce fichier déplace la frontière lintable/jugement :
# les agents gardent le jugement, le script porte le mécanique.
#
# Deux modes de sélection, un par agent :
#   --diff <range>   fichiers touchés par un diff   (gate de PR, `code-reviewer`)
#   --scope <chemin> arbre entier sous un chemin    (audit, `intake-auditor`)
#
# Les seuils et motifs viennent du profil-projet et se passent en option : le
# script ne lit PAS `.claude/project-profile.md` (markdown libre, parsing
# fragile). Sans option, il applique le défaut universel et le DIT dans son
# rapport — « profil absent ⇒ grille universelle seule et trace », mécanisé.
#
# Portabilité : bash 3.2 (macOS) et BSD grep. Donc ni `mapfile`, ni `grep -P`,
# ni `grep -o` sur des motifs à captures. Uniquement POSIX + `grep -E`.
#
# Sortie : rapport lisible + `== Résumé ==` citable dans un verdict.
# Exit   : 0 aucun hit · 1 au moins un hit · 2 erreur d'usage.

set -uo pipefail

VERSION="1"

MODE=""
RANGE=""
SCOPE=""
SRC_DIRS="src"
PAGE_SUFFIX="-page.ts"
ARCHAEOLOGY_PATTERN='ADR-[0-9]|spec [0-9]{3}|§ ?[A-Z]|ajouté pour|/\*\*'
LOC_THRESHOLD=250
TEMPLATE_THRESHOLD=150
DEPS_THRESHOLD=6
ZONELESS=0
IMMUTABILITY=0
STATE_HOLDER_PATTERN='store|facade'
DEFAULTED=""

usage() {
  cat <<'EOF'
Usage :
  aak-checks.sh --diff <range>   [options]
  aak-checks.sh --scope <chemin> [options]
  aak-checks.sh symbol-usage <symbole> [--src <dirs>]

Options (valeurs du profil-projet ; défaut universel sinon) :
  --src <dirs>              racines de source, séparées par des espaces (défaut : src)
  --page-suffix <suffixe>   suffixe des pages routées (défaut : -page.ts)
  --archaeology <regex>     motif grep d'archéologie du profil
  --loc <n>                 seuil LOC composant (défaut : 250)
  --template-lines <n>      seuil de lignes de template inline (défaut : 150)
  --deps <n>                seuil de collaborateurs injectés (défaut : 6)
  --zoneless                le projet est zoneless (interdit les helpers zone en spec)
  --immutability            le profil porte « Immutabilité: strict »
  --state-holders <regex>   motif de nom de fichier des détenteurs d'état
                            (défaut : store|facade) — scope du check « writable exposé »

Exit : 0 aucun hit · 1 au moins un hit · 2 erreur d'usage.
EOF
}

# --- Sous-commande paramétrée ------------------------------------------------
# Le nombre de sites d'appel d'un symbole ne se déduit pas du diff seul : c'est
# l'agent qui fournit le symbole (jugement), le script qui compte (mécanique).

if [ "${1:-}" = "symbol-usage" ]; then
  symbol="${2:-}"
  [ -n "$symbol" ] || { echo "symbol-usage exige un symbole" >&2; exit 2; }
  shift 2
  [ "${1:-}" = "--src" ] && { SRC_DIRS="$2"; shift 2; }

  hits_file="$(mktemp "${TMPDIR:-/tmp}/aak-symbol.XXXXXX")"
  defs_file="$(mktemp "${TMPDIR:-/tmp}/aak-symbol-defs.XXXXXX")"
  trap 'rm -f "$hits_file" "$defs_file"' EXIT

  echo "== aak-checks v$VERSION — sites d'appel de « $symbol » =="
  grep -rHnE "(^|[^A-Za-z0-9_])${symbol}([^A-Za-z0-9_]|$)" $SRC_DIRS 2>/dev/null > "$hits_file"

  # Fichier de définition = celui qui déclare le symbole, pas ceux qui l'usent.
  grep -E "(export|declare)[[:space:]]+((abstract[[:space:]]+)?class|function|const|let|var|type|interface|enum)[[:space:]]+${symbol}([^A-Za-z0-9_]|$)" "$hits_file" 2>/dev/null \
    | cut -d: -f1 | sort -u > "$defs_file"

  external_file="$(mktemp "${TMPDIR:-/tmp}/aak-symbol-ext.XXXXXX")"
  cp "$hits_file" "$external_file"
  while IFS= read -r d; do
    [ -n "$d" ] || continue
    grep -v "^$d:" "$external_file" > "$external_file.next" 2>/dev/null || :
    mv "$external_file.next" "$external_file"
  done < "$defs_file"

  while IFS= read -r line; do
    [ -n "$line" ] || continue
    echo "  $(printf '%s' "$line" | cut -c1-200)"
  done < "$hits_file"

  total="$(grep -c . "$hits_file" 2>/dev/null)"; total="${total:-0}"
  external="$(grep -c . "$external_file" 2>/dev/null)"; external="${external:-0}"
  defs="$(grep -c . "$defs_file" 2>/dev/null)"; defs="${defs:-0}"
  rm -f "$external_file"

  echo
  echo "== Résumé : $total occurrence(s), $defs fichier(s) de définition, $external hors définition =="
  if [ "$external" -le 1 ]; then
    echo "  ⚠ ≤ 1 site d'appel hors définition : indirection spéculative sauf justification acquise"
    echo "    (2e cas d'usage dans le diff, API publique de barrel documentée, ADR ou ticket P0/P1)"
  fi
  exit 0
fi

# --- Options -----------------------------------------------------------------

while [ $# -gt 0 ]; do
  case "$1" in
    --diff)          MODE="diff"; RANGE="${2:-}"; shift 2 ;;
    --scope)         MODE="scope"; SCOPE="${2:-}"; shift 2 ;;
    --src)           SRC_DIRS="${2:-}"; shift 2 ;;
    --page-suffix)   PAGE_SUFFIX="${2:-}"; shift 2 ;;
    --archaeology)   ARCHAEOLOGY_PATTERN="${2:-}"; shift 2 ;;
    --loc)           LOC_THRESHOLD="${2:-}"; shift 2 ;;
    --template-lines) TEMPLATE_THRESHOLD="${2:-}"; shift 2 ;;
    --deps)          DEPS_THRESHOLD="${2:-}"; shift 2 ;;
    --zoneless)      ZONELESS=1; shift ;;
    --immutability)  IMMUTABILITY=1; shift ;;
    --state-holders) STATE_HOLDER_PATTERN="${2:-}"; shift 2 ;;
    -h|--help)       usage; exit 0 ;;
    *) echo "option inconnue : $1" >&2; usage >&2; exit 2 ;;
  esac
done

[ -n "$MODE" ] || { usage >&2; exit 2; }

# --- Sélection des fichiers --------------------------------------------------

TMP="${TMPDIR:-/tmp}/aak-checks.$$"
mkdir -p "$TMP"
trap 'rm -rf "$TMP"' EXIT

FILES="$TMP/files"
: > "$FILES"

if [ "$MODE" = "diff" ]; then
  [ -n "$RANGE" ] || { echo "--diff exige une plage (p. ex. main...HEAD)" >&2; exit 2; }
  git diff --name-only --diff-filter=ACMR "$RANGE" 2>/dev/null \
    | grep -E '\.ts$' > "$FILES"
  if [ ! -s "$FILES" ] && ! git rev-parse --verify --quiet "${RANGE%%.*}" > /dev/null 2>&1; then
    echo "plage git « $RANGE » inexploitable" >&2
    exit 2
  fi
else
  [ -d "$SCOPE" ] || { echo "--scope « $SCOPE » n'est pas un répertoire" >&2; exit 2; }
  find "$SCOPE" -name '*.ts' -type f > "$FILES"
fi

# Un fichier supprimé par le diff n'est plus lisible : on ne garde que l'existant.
EXISTING="$TMP/existing"
: > "$EXISTING"
while IFS= read -r f; do
  [ -f "$f" ] && printf '%s\n' "$f" >> "$EXISTING"
done < "$FILES"

SPECS="$TMP/specs"
SOURCES="$TMP/sources"
grep -E '\.spec\.ts$' "$EXISTING" > "$SPECS" 2>/dev/null || :
grep -vE '\.spec\.ts$' "$EXISTING" > "$SOURCES" 2>/dev/null || :

file_count() { n="$(grep -c . "$1" 2>/dev/null)"; echo "${n:-0}"; }

# --- Rapport -----------------------------------------------------------------

TOTAL_HITS=0
FAILED_CHECKS=""

# Ouvre une section de check ; les hits suivants lui sont rattachés.
section() {
  CURRENT_CHECK="$1"
  CURRENT_HITS=0
  printf '\n[%s] %s\n' "$1" "$2"
}

hit() {
  CURRENT_HITS=$((CURRENT_HITS + 1))
  TOTAL_HITS=$((TOTAL_HITS + 1))
  echo "  ✗ $1"
}

close_section() {
  if [ "$CURRENT_HITS" -eq 0 ]; then
    echo "  ✓ aucun hit"
  else
    case " $FAILED_CHECKS " in
      *" $CURRENT_CHECK "*) : ;;
      *) FAILED_CHECKS="$FAILED_CHECKS $CURRENT_CHECK" ;;
    esac
  fi
}

note_default() { DEFAULTED="$DEFAULTED $1"; }

echo "== aak-checks v$VERSION =="
if [ "$MODE" = "diff" ]; then
  echo "mode : diff $RANGE — $(file_count "$EXISTING") fichier(s) .ts"
else
  echo "mode : scope $SCOPE — $(file_count "$EXISTING") fichier(s) .ts"
fi

# --- 1. Forme d'export : `export default` réservé aux pages routées ----------

section "export-default" "\`export default\` hors page routée (suffixe « $PAGE_SUFFIX »)"
while IFS= read -r f; do
  case "$f" in *"$PAGE_SUFFIX") continue ;; esac
  grep -HnE '^[[:space:]]*export default' "$f" 2>/dev/null | while IFS= read -r l; do
    echo "$l"
  done | while IFS= read -r l; do
    echo "HIT:$l"
  done
done < "$SOURCES" > "$TMP/export-default"
while IFS= read -r l; do
  [ -n "$l" ] || continue
  hit "${l#HIT:} — default réservé aux pages routées ; symbole consommé par nom → export nommé"
done < "$TMP/export-default"
close_section

# --- 2. `effect()` nu dans le constructeur ----------------------------------

section "effect-nu" "\`effect()\` appelé nu dans un constructeur (doit être une propriété nommée)"
while IFS= read -r f; do
  awk -v file="$f" '
    /constructor[[:space:]]*\(/ { inctor = 1; depth = 0 }
    inctor {
      opens = gsub(/\{/, "{"); closes = gsub(/\}/, "}")
      depth += opens - closes
      if (depth > 0 && $0 ~ /^[[:space:]]*effect\(/) print file ":" NR
      if (depth <= 0 && opens + closes > 0) inctor = 0
    }
  ' "$f" 2>/dev/null
done < "$SOURCES" > "$TMP/effect-nu"
while IFS= read -r l; do
  [ -n "$l" ] || continue
  hit "$l — assigner à un champ \`readonly xxxEffect = effect(…)\` (découvrable, porteur de l'EffectRef)"
done < "$TMP/effect-nu"
close_section

# --- 3. Régime zone : helpers zone interdits en zoneless --------------------

section "zoneless-helpers" "helpers zone dans les specs (projet zoneless)"
if [ "$ZONELESS" -eq 1 ]; then
  while IFS= read -r f; do
    grep -HnE '(^|[^A-Za-z0-9_])(fakeAsync|waitForAsync|flushMicrotasks)[[:space:]]*\(' "$f" 2>/dev/null
  done < "$SPECS" > "$TMP/zone"
  while IFS= read -r l; do
    [ -n "$l" ] || continue
    hit "$(printf '%s' "$l" | cut -d: -f1-2) — helper zone sans \`zone.js\` : plante au runtime ; fake timers du runner + \`await fixture.whenStable()\`"
  done < "$TMP/zone"
else
  echo "  — non applicable (régime zone non déclaré : passer --zoneless si le profil l'est)"
  note_default "régime zone"
fi
close_section

# --- 4. Archéologie dans les commentaires -----------------------------------

section "archeologie" "références d'archéologie dans les commentaires et titres de test"
: > "$TMP/archeo"
while IFS= read -r f; do
  grep -HnE "$ARCHAEOLOGY_PATTERN" "$f" 2>/dev/null >> "$TMP/archeo"
done < "$EXISTING"
while IFS= read -r l; do
  [ -n "$l" ] || continue
  hit "$(printf '%s' "$l" | cut -c1-160)"
done < "$TMP/archeo"
if [ -s "$TMP/archeo" ]; then
  touched="$(cut -d: -f1 "$TMP/archeo" | sort -u | grep -c .)"; touched="${touched:-0}"
  if [ "$touched" -ge 3 ]; then
    echo "  ⚠ SURFACE SYSTÉMIQUE : $touched fichiers porteurs — audit de surface exigé (verdict REJECTED tant qu'elle n'est pas traitée)"
  fi
fi
close_section

# --- 5. Conventions de test mécanisables ------------------------------------

section "tests-interdits" "patterns de test interdits par le contrat"
: > "$TMP/tests"
while IFS= read -r f; do
  grep -HnE '(^|[^A-Za-z0-9_])(it|test|describe)\.(only|skip|todo)[[:space:]]*\(|(^|[^A-Za-z0-9_])(fit|fdescribe|xit|xdescribe)[[:space:]]*\(' "$f" 2>/dev/null \
    | sed 's/$/ ← test exclu ou désactivé résiduel/' >> "$TMP/tests"
  grep -HnE 'toMatchSnapshot|toMatchInlineSnapshot' "$f" 2>/dev/null \
    | sed 's/$/ ← snapshot interdit (assertions explicites ; golden toEqual sur constante toléré)/' >> "$TMP/tests"
  grep -HnE '(^|[^A-Za-z0-9_])fireEvent\.' "$f" 2>/dev/null \
    | sed 's/$/ ← userEvent plutôt que fireEvent/' >> "$TMP/tests"
  grep -HnE 'getBy(All)?TestId|queryBy(All)?TestId|findBy(All)?TestId' "$f" 2>/dev/null \
    | sed 's/$/ ← requête par rôle ou nom accessible, sauf justification/' >> "$TMP/tests"
  # Boucle qui GÉNÈRE des `it` — le `it` doit être dans le CORPS de la boucle,
  # pas simplement à proximité. La proximité (« un `it` dans les 6 lignes qui
  # suivent ») flaguait toute boucle écrite DANS un test suivi d'un autre test :
  # faux positif garanti sur n'importe quelle vraie suite (mesuré sur un dépôt
  # client : 41 hits, zéro vrai). L'imbrication se décide au comptage
  # d'accolades — une boucle n'est retenue que si un `it` vit sous son bloc.
  awk -v file="$f" '
    {
      isloop = ($0 ~ /(^|[^A-Za-z0-9_.])for[[:space:]]*\(/ || $0 ~ /\.forEach[[:space:]]*\(/)
      isit   = ($0 ~ /^[[:space:]]*(it|test)[[:space:]]*\(/)
      if (isit) for (d in pending) if (d + 0 <= depth) flag[pending[d]] = 1
      opens = gsub(/\{/, "{"); closes = gsub(/\}/, "}")
      newdepth = depth + opens - closes
      if (isloop && newdepth > depth) pending[newdepth] = NR
      for (d in pending) if (d + 0 > newdepth) delete pending[d]
      depth = newdepth
    }
    END {
      for (i = 1; i <= NR; i++)
        if (i in flag) print file ":" i " ← boucle générant des `it` : passer à it.each/describe.each (un cas cassé doit être nommé au runner)"
    }
  ' "$f" 2>/dev/null >> "$TMP/tests"
done < "$SPECS"
while IFS= read -r l; do
  [ -n "$l" ] || continue
  hit "$(printf '%s' "$l" | cut -c1-200)"
done < "$TMP/tests"
close_section

# --- 6. Sécurité / robustesse -----------------------------------------------

section "securite" "résidus de debug et injections non justifiées"
: > "$TMP/secu"
while IFS= read -r f; do
  grep -HnE '(^|[^A-Za-z0-9_.])console\.(log|debug)[[:space:]]*\(' "$f" 2>/dev/null \
    | sed 's/$/ ← console résiduel/' >> "$TMP/secu"
  grep -HnE 'innerHTML|bypassSecurityTrust' "$f" 2>/dev/null \
    | sed 's/$/ ← injection HTML : exige une justification ADR/' >> "$TMP/secu"
done < "$SOURCES"
while IFS= read -r l; do
  [ -n "$l" ] || continue
  hit "$(printf '%s' "$l" | cut -c1-200)"
done < "$TMP/secu"
close_section

# --- 7. Cross-platform : capacité native importée en direct -----------------

section "cross-platform" "capacité plateforme importée directement dans un composant"
: > "$TMP/xplat"
while IFS= read -r f; do
  grep -qE '@Component[[:space:]]*\(' "$f" 2>/dev/null || continue
  grep -HnE "from[[:space:]]*['\"](@capacitor/|electron|@tauri-apps/)" "$f" 2>/dev/null \
    | sed 's/$/ ← passer par une abstraction injectable (InjectionToken + impl)/' >> "$TMP/xplat"
done < "$SOURCES"
while IFS= read -r l; do
  [ -n "$l" ] || continue
  hit "$(printf '%s' "$l" | cut -c1-200)"
done < "$TMP/xplat"
close_section

# --- 8. Immutabilité (opt-in) -----------------------------------------------

section "immutabilite" "writable exposé et mutation en place (profil « Immutabilité: strict »)"
if [ "$IMMUTABILITY" -eq 1 ]; then
  : > "$TMP/immu"
  while IFS= read -r f; do
    # Le writable exposé ne se juge que sur un DÉTENTEUR D'ÉTAT : dans un
    # composant ordinaire, un `signal()` writable local est la norme, pas une
    # violation. Élargir ce grep à tout le source produit un faux positif par
    # composant — le contrat le scope aux fichiers store/facade, pas le script.
    if printf '%s' "$(basename "$f")" | grep -qE "$STATE_HOLDER_PATTERN"; then
      # `private readonly state = signal(…)` + `.asReadonly()` est LE pattern
      # recommandé : seul le writable *exposé* est une violation. Un grep qui ne
      # distingue pas les deux flague la bonne pratique.
      grep -HnE 'readonly[[:space:]]+[A-Za-z0-9_]+[[:space:]]*=[[:space:]]*signal[[:space:]]*(<[^>]*>)?[[:space:]]*\(|:[[:space:]]*WritableSignal' "$f" 2>/dev/null \
        | grep -vE '(^|[^A-Za-z0-9_])(private|protected)[[:space:]]|readonly[[:space:]]+#' \
        | sed 's/$/ ← writable exposé par un détenteur d'"'"'état : rendre en .asReadonly() ou Signal<T>/' >> "$TMP/immu"
    fi
    grep -HnE '\.(push|splice|sort|reverse|unshift|shift|pop)[[:space:]]*\(' "$f" 2>/dev/null \
      | sed 's/$/ ← mutation en place À TRIER (escape hatch builder ou hot path ?) : sinon maj immuable/' >> "$TMP/immu"
  done < "$SOURCES"
  while IFS= read -r l; do
    [ -n "$l" ] || continue
    hit "$(printf '%s' "$l" | cut -c1-200)"
  done < "$TMP/immu"
else
  echo "  — non applicable (convention opt-in : passer --immutability si le profil porte « strict »)"
  note_default "immutabilité"
fi
close_section

# --- 9. Alias de type nu vers un primitif -----------------------------------

section "alias-nu" "alias de type nu vers un primitif (aucune type-safety sans branding)"
: > "$TMP/alias"
while IFS= read -r f; do
  grep -HnE '^[[:space:]]*(export[[:space:]]+)?type[[:space:]]+[A-Za-z0-9_]+[[:space:]]*=[[:space:]]*(string|number|boolean)[[:space:]]*;' "$f" 2>/dev/null \
    | sed 's/$/ ← branded type, ou le primitif directement/' >> "$TMP/alias"
done < "$SOURCES"
while IFS= read -r l; do
  [ -n "$l" ] || continue
  hit "$(printf '%s' "$l" | cut -c1-200)"
done < "$TMP/alias"
close_section

# --- 10. Altitude composant (advisory) --------------------------------------

section "altitude" "composants au-dessus des seuils (advisory — LOC $LOC_THRESHOLD / template $TEMPLATE_THRESHOLD / deps $DEPS_THRESHOLD)"
while IFS= read -r f; do
  grep -qE '@Component[[:space:]]*\(' "$f" 2>/dev/null || continue
  loc="$(grep -c '' "$f")"
  deps="$(grep -cE '(^|[^A-Za-z0-9_])inject\(' "$f")"
  tpl="$(awk '
    /template:[[:space:]]*`/ { intpl = 1; next }
    intpl && /`/ { intpl = 0; next }
    intpl { n++ }
    END { print n + 0 }
  ' "$f")"
  over=""
  [ "$loc" -ge "$LOC_THRESHOLD" ] && over="$over ${loc} LOC"
  [ "$tpl" -ge "$TEMPLATE_THRESHOLD" ] && over="$over ${tpl} l. template"
  [ "$deps" -ge "$DEPS_THRESHOLD" ] && over="$over ${deps} deps"
  [ -n "$over" ] && hit "$f —$over — candidats découpe : presenter de dérivation, sous-composants, facade de coordination"
done < "$SOURCES"
close_section

# --- 11. God component : dérivation mêlée à l'interaction DOM ----------------

section "presenter" "dérivation non triviale mêlée à l'interaction DOM (candidat presenter)"
while IFS= read -r f; do
  grep -qE '@Component[[:space:]]*\(' "$f" 2>/dev/null || continue
  derivation="$(grep -cE 'computed\(|\.map\(|Math\.' "$f")"
  dom="$(grep -cE 'viewChild|addEventListener|getBoundingClientRect|\.focus\(|\(click\)' "$f")"
  if [ "$derivation" -ge 2 ] && [ "$dom" -ge 2 ]; then
    hit "$f — dérivation ($derivation) × DOM ($dom) — sortir la dérivation dans un presenter sans dépendance DOM"
  fi
done < "$SOURCES"
close_section


# --- 12. Opérations qu'un revert ne défait pas (advisory) --------------------

section "irreversible" "opérations que revenir en arrière sur le code ne défait pas"
: > "$TMP/irrev"
while IFS= read -r f; do
  grep -HnE 'deleteDatabase[[:space:]]*\(|onupgradeneeded|(localStorage|sessionStorage)[[:space:]]*\.[[:space:]]*(clear|removeItem)[[:space:]]*\(|(objectStore|store|db|table)[[:space:]]*\.[[:space:]]*clear[[:space:]]*\(|(DB|SCHEMA|STORAGE)_VERSION' "$f" 2>/dev/null \
    | sed 's/$/ ← état persistant détruit ou migré : un revert du code ne le restaure pas/' >> "$TMP/irrev"
done < "$SOURCES"
while IFS= read -r l; do
  [ -n "$l" ] || continue
  hit "$(printf '%s' "$l" | cut -c1-200)"
done < "$TMP/irrev"
close_section

# --- Résumé ------------------------------------------------------------------

echo
echo "== Résumé =="
if [ "$TOTAL_HITS" -eq 0 ]; then
  echo "aucun hit sur $(file_count "$EXISTING") fichier(s)."
else
  echo "$TOTAL_HITS hit(s) —$FAILED_CHECKS"
fi
if [ -n "$DEFAULTED" ]; then
  echo "profil non transmis pour :$DEFAULTED — défaut universel appliqué, à tracer dans le verdict."
fi
echo "(advisory, non bloquants par défaut : altitude, presenter, irreversible — cf. contrat d'agent)"

[ "$TOTAL_HITS" -eq 0 ] && exit 0
exit 1
