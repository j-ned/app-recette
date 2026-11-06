#!/usr/bin/env bash
# AAK — validation du contrat de spec (le handoff entre agents).
#
# La spec est le blackboard partagé : `architect` y pose `## Plan technique`,
# `qa` `## Plan de test` (un bloc `### Tranche <n>` par tranche), `angular-expert`
# `## Journal des tranches` puis `## Verify`, `code-reviewer` `## Review code`.
# Chaque agent LIT ce que le précédent a écrit — mais rien ne vérifiait la FORME
# de ce qui est transmis. Dans une chaîne multi-agents, le point de fragilité
# n'est pas chaque agent pris isolément : c'est le handoff.
# Une section incomplète ne casse rien tout de suite ; elle se paye un étage
# plus loin, quand l'agent suivant travaille sur un contrat troué.
#
# Le script valide la FORME des sections PRÉSENTES, jamais leur présence :
# une spec en cours de cycle manque légitimement les sections à venir. Pour
# exiger une section (contrôle de prérequis à un handoff), utiliser --require.
#
# Portabilité : bash 3.2 (macOS) et BSD grep — ni `mapfile`, ni `grep -P`.
#
# Usage  : aak-spec-lint.sh <spec.md> [--require '## Section']...
# Sortie : exit 0 si le contrat est tenu ; exit 1 + violations ; exit 2 usage.

set -uo pipefail

VERSION="2"

SPEC=""
REQUIRED=""

while [ $# -gt 0 ]; do
  case "$1" in
    --require) REQUIRED="$REQUIRED|${2:-}"; shift 2 ;;
    -h|--help)
      echo "Usage : aak-spec-lint.sh <spec.md> [--require '## Section']..."
      exit 0 ;;
    *) SPEC="$1"; shift ;;
  esac
done

[ -n "$SPEC" ] || { echo "usage : aak-spec-lint.sh <spec.md> [--require '## Section']..." >&2; exit 2; }
[ -f "$SPEC" ] || { echo "spec introuvable : $SPEC" >&2; exit 2; }

violations=0
checked=0

fail() { violations=$((violations + 1)); echo "  ✗ $1"; }
pass() { checked=$((checked + 1)); echo "  ✓ $1"; }

has_section() { grep -qE "^$1[[:space:]]*$" "$SPEC"; }

# Corps d'une section : du heading jusqu'au prochain `## ` (exclu).
section_body() {
  awk -v marker="$1" '
    $0 ~ "^" marker "[[:space:]]*$" { capturing = 1; next }
    capturing && /^## / { capturing = 0 }
    capturing { print }
  ' "$SPEC"
}

echo "== aak-spec-lint v$VERSION — $SPEC =="

# --- Prérequis explicites (contrôle de handoff) ------------------------------

if [ -n "$REQUIRED" ]; then
  echo
  echo "[prérequis]"
  # Découpage sur `|` via IFS : une boucle `while` derrière un pipe tournerait
  # dans un sous-shell, où les compteurs de violations ne survivraient pas.
  old_ifs="$IFS"
  IFS='|'
  set -- ${REQUIRED#|}
  IFS="$old_ifs"
  for req in "$@"; do
    [ -n "$req" ] || continue
    if grep -qE "^$req[[:space:]]*$" "$SPEC"; then
      pass "$req présent"
    else
      fail "$req ABSENT — handoff prématuré"
    fi
  done
fi

# --- `## Plan de test` : une preuve RED chiffrée PAR TRANCHE ----------------
# Le cycle se joue tranche par tranche (`### Tranche <n> — <nom>`) : chaque
# tranche porte SA preuve. Une preuve globale en fin de section laisserait
# passer un lot ré-agrégé — exactement le test-first que le découpage remplace.
# Spec sans bloc `### Tranche` : tranche unique assumée, contrôle global (le
# contrat d'avant le découpage reste valide pour un changement mono-comportement).

# Pour chaque tranche : `<preuve chiffrée>|<total cité>|<0 failed>|<titre>`.
tranche_report() {
  section_body '## Plan de test' | awk '
    function emit() { printf "%d|%d|%d|%s\n", failed, total, zero, name }
    /^### Tranche/ {
      if (name != "") emit()
      name = $0; failed = 0; total = 0; zero = 0
      next
    }
    /^### / { if (name != "") { emit(); name = "" } next }
    {
      if (name == "") next
      if ($0 ~ /[0-9]+ *failed/) failed = 1
      if ($0 ~ /[0-9]+ *total/) total = 1
      if ($0 ~ /(^|[^0-9])0 *failed/) zero = 1
    }
    END { if (name != "") emit() }
  '
}

if has_section '## Plan de test'; then
  echo
  echo "[## Plan de test]"
  body="$(section_body '## Plan de test')"
  tranches="$(tranche_report)"

  if [ -n "$tranches" ]; then
    while IFS='|' read -r t_failed t_total t_zero t_name; do
      [ -n "${t_name:-}" ] || continue
      label="$(printf '%s' "$t_name" | sed 's/^### *//')"

      if [ "$t_failed" = "1" ] && [ "$t_total" = "1" ]; then
        pass "« $label » : preuve RED chiffrée présente"
      else
        fail "« $label » : preuve RED « X failed / Y total » absente ou incomplète — chaque tranche prouve SON rouge"
      fi

      if [ "$t_zero" = "1" ]; then
        fail "« $label » : « 0 failed » — aucun test ne tombe, ce n'est pas un RED"
      fi
    done <<TRANCHES
$tranches
TRANCHES
  else
    if printf '%s' "$body" | grep -qE '[0-9]+ *failed'; then
      pass "preuve RED chiffrée présente (tranche unique)"
    else
      fail "aucune preuve RED chiffrée — le contrat exige « X failed / Y total » issu de la commande test complète du profil"
    fi

    if printf '%s' "$body" | grep -qE '[0-9]+ *total'; then
      pass "total de tests cité"
    else
      fail "le total de tests manque — « X failed / Y total » incomplet"
    fi

    # Un RED sans échec est un RED qui n'en est pas un : les tests n'exercent rien.
    if printf '%s' "$body" | grep -qE '(^|[^0-9])0 *failed'; then
      fail "« 0 failed » : aucun test ne tombe — ce n'est pas un RED (un test qui passe n'exerce rien)"
    fi
  fi
fi

# --- `## Journal des tranches` : GREEN et refactor, tranche par tranche ------
# Le REFACTOR est le temps du cycle que tout le monde saute. Une ligne de
# journal sans mention de refactor ne dit pas « rien à faire », elle dit « pas
# regardé » : `refactor : aucun` est une réponse valide, l'omission non.

if has_section '## Journal des tranches'; then
  echo
  echo "[## Journal des tranches]"
  lines="$(section_body '## Journal des tranches' | grep -E '^- .*Tranche' || true)"

  if [ -z "$lines" ]; then
    fail "journal sans aucune ligne de tranche (« - **Tranche <n> — <nom>** : … »)"
  else
    while IFS= read -r line; do
      [ -n "$line" ] || continue
      label="$(printf '%s' "$line" | sed -e 's/^- *//' -e 's/ *:.*$//' -e 's/\*\*//g')"

      if printf '%s' "$line" | grep -qE 'GREEN'; then
        pass "« $label » : GREEN tracé"
      else
        fail "« $label » : pas de GREEN tracé — une tranche journalisée est une tranche franchie"
      fi

      if printf '%s' "$line" | grep -qiE 'refactor'; then
        pass "« $label » : refactor statué"
      else
        fail "« $label » : refactor non statué — le 3ᵉ temps du cycle se trace, « refactor : aucun » compris"
      fi
    done <<JOURNAL
$lines
JOURNAL
  fi
fi

# --- `## Verify` : les 4 éléments de la preuve runtime ----------------------

if has_section '## Verify'; then
  echo
  echo "[## Verify]"
  body="$(section_body '## Verify')"

  if printf '%s' "$body" | grep -qiE '\bN/A\b'; then
    pass "exception déclarée (N/A) — le type d'exception doit être cité"
  else
    if printf '%s' "$body" | grep -qE '\bPASS\b'; then
      pass "verdict PASS explicite"
    else
      fail "verdict PASS absent — une preuve de verify runtime sans verdict n'en est pas une"
    fi

    if printf '%s' "$body" | grep -qiE '!\[|\.png|\.jpg|\.jpeg|\.webp|capture|screenshot'; then
      pass "capture d'écran référencée"
    else
      fail "aucune capture d'écran — élément 3/4 de la preuve manquant"
    fi

    if printf '%s' "$body" | grep -qiE 'console'; then
      pass "état de la console mentionné"
    else
      fail "console non statuée — élément 4/4 de la preuve manquant (« aucune erreur ni warning »)"
    fi

    if printf '%s' "$body" | grep -qiE '(^|[^a-z])(/|https?://|route|url|étape|step)'; then
      pass "steps reproductibles présents"
    else
      fail "aucun step reproductible (route/URL ouverte, action effectuée) — élément 1/4 manquant"
    fi
  fi
fi

# --- `## Review code` : le verdict est un formulaire, pas une prose ---------

if has_section '## Review code'; then
  echo
  echo "[## Review code]"
  body="$(section_body '## Review code')"

  for label in \
    'Verdict' \
    'Gates CI locaux' \
    'Checks mécaniques' \
    'Warnings de gate' \
    'Rendu compilé' \
    'Preuve de verify runtime' \
    'Score de mutation' \
    'Conventions Angular 20' \
    'Cross-platform' \
    'Tests' \
    'Sécurité' \
    'Alignement spec'
  do
    if printf '%s' "$body" | grep -qF "$label"; then
      pass "ligne « $label » présente"
    else
      fail "ligne « $label » ABSENTE du verdict — format de sortie non tenu"
    fi
  done

  verdict_line="$(printf '%s' "$body" | grep -E '\*\*Verdict\*\*' | head -1)"
  case "$verdict_line" in
    *APPROVED*|*REJECTED*) pass "verdict typé (APPROVED / REJECTED)" ;;
    *) fail "verdict ni APPROVED ni REJECTED — la gate doit trancher" ;;
  esac

  # Le garde-fou qui compte : « jamais d'APPROVED sans preuve de verify runtime ».
  case "$verdict_line" in
    *APPROVED*)
      verify_line="$(printf '%s' "$body" | grep -F 'Preuve de verify runtime' | head -1)"
      case "$verify_line" in
        *✅*|*N/A*) pass "APPROVED adossé à une preuve de verify runtime (✅ ou N/A)" ;;
        *) fail "APPROVED alors que « Preuve de verify runtime » n'est ni ✅ ni N/A — compiler n'est pas s'exécuter" ;;
      esac
      ;;
    *REJECTED*)
      if printf '%s' "$body" | grep -qF 'Points à corriger'; then
        pass "REJECTED accompagné de points à corriger"
      else
        fail "REJECTED sans « Points à corriger » — un rejet sans point actionnable fait boucler le cycle à vide"
      fi
      ;;
  esac
fi

# --- `## Intake audit` : les sections que le rapport doit porter ------------

if has_section '## Intake audit'; then
  echo
  echo "[## Intake audit]"
  body="$(section_body '## Intake audit')"

  for label in \
    'Légende des catégories' \
    'Constats' \
    'Synthèse' \
    'Priorités absolues'
  do
    if printf '%s' "$body" | grep -qF "$label"; then
      pass "sous-section « $label » présente"
    else
      fail "sous-section « $label » ABSENTE — le rapport doit rester lisible par un tiers sans accès au contrat"
    fi
  done

  if printf '%s' "$body" | grep -qiE 'anti-pattern-matching|faux positifs assumés'; then
    pass "section anti-pattern-matching / faux positifs présente"
  else
    fail "section anti-pattern-matching ABSENTE — elle est bloquante et non-vide par contrat"
  fi
fi

# --- Résumé ------------------------------------------------------------------

echo
if [ "$violations" -eq 0 ]; then
  echo "== Contrat de spec tenu ($checked assertion(s)) =="
  exit 0
fi
echo "== $violations violation(s) du contrat de spec sur $((checked + violations)) assertion(s) =="
exit 1
