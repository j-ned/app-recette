#!/usr/bin/env bash
# AAK — pilote de la revue de PR indépendante, hors session.
#
# CE QUE ÇA ACHÈTE
# `/aak-pr-review` n'existe que si quelqu'un ouvre une session et la tape —
# c'est-à-dire précisément pas les jours où un second regard servirait. Ce
# script fait tourner le MÊME contrat `pr-reviewer` à l'ouverture d'une PR, sans
# personne. La différence entre un outil qu'on invoque et un filet qui tourne.
#
# LA FRONTIÈRE, COMME PARTOUT ICI
# Le script fait le DÉTERMINISTE : résoudre la base et le diff, appliquer les
# garde-fous de coût, assembler le brief par POINTEURS, publier un unique
# commentaire. Le JUGEMENT reste entier dans le contrat de l'agent — ce script
# ne lit pas une ligne de code et ne décide d'aucun finding.
#
# CE QUE ÇA NE FAIT PAS, ET NE FERA PAS
# - Aucun verdict, aucune gate, aucun check bloquant : il sort 0 quoi qu'il
#   arrive. Une revue qui bloque un merge est une gate, et la gate du cycle
#   c'est `code-reviewer`, pas celui-ci.
# - Aucun commentaire inline, aucune review GitHub (approve / request-changes).
# - Il ne transmet jamais le Plan technique ni la Review code d'une spec AAK :
#   l'indépendance de la lecture EST la valeur. Il passe des chemins et des noms
#   de sections, jamais du contenu recopié.
#
# ICI, C'EST L'AGENT UNIQUE — ET RIEN D'AUTRE
# La commande en session joue un pipeline de quatre sous-agents. Ce script n'en
# joue AUCUN : un seul `claude -p`, sans `mode`, la forme que le harnais d'evals
# joue et la seule dont on ait une mesure (cas `009`/`010`, cf. PR #59).
#
# Un bash ne peut pas lancer le pipeline : le contrat interdit à l'agent
# d'en invoquer un autre, et orchestrer quatre passes depuis ici serait un
# second orchestrateur à maintenir en parallèle de la commande. Tant que ce
# n'est pas écrit ET mesuré, aucun interrupteur ne le promet — un drapeau qui
# n'implémente rien est pire que son absence : il fait croire qu'on a payé pour
# une lecture qu'on n'a pas eue. (Trouvé par l'agent lui-même sur ce diff.)
#
# LIMITE CONNUE — la sortie n'entre pas dans `.claude/.aak-metrics.jsonl` : le
# hook de collecte ne voit que les artefacts portant un verdict, et ce contrat
# n'en rend jamais. Cf. issue #60. En attendant, ce qui est publié ici n'est pas
# mesuré.
#
# Usage  : aak-pr-review.sh --pr <numéro> [--base <ref>] [--dry-run]
# Exit   : 0 TOUJOURS, sauf erreur d'usage (2).

set -uo pipefail

MARKER='<!-- aak-pr-review -->'

PR=""
BASE=""
DRY_RUN=0

CONTRACT="${AAK_PR_REVIEW_CONTRACT:-.claude/agents/pr-reviewer.md}"
MAX_FILES="${AAK_PR_REVIEW_MAX_FILES:-50}"
MAX_DIFF_LINES="${AAK_PR_REVIEW_MAX_DIFF_LINES:-2000}"
PATHS="${AAK_PR_REVIEW_PATHS:-}"
SKIP_LABEL="${AAK_PR_REVIEW_SKIP_LABEL:-aak-skip-review}"
PROFILE="${AAK_PR_REVIEW_PROFILE:-.claude/project-profile.md}"

while [ $# -gt 0 ]; do
  case "$1" in
    --pr)      PR="${2:-}"; shift 2 ;;
    --base)    BASE="${2:-}"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help)
      echo "Usage : aak-pr-review.sh --pr <numéro> [--base <ref>] [--dry-run]"
      exit 0 ;;
    *) echo "option inconnue : $1" >&2; exit 2 ;;
  esac
done

[ -n "$PR" ] || { echo "--pr est requis" >&2; exit 2; }
case "$PR" in ''|*[!0-9]*) echo "--pr doit être un numéro" >&2; exit 2 ;; esac

# Toute sortie anticipée est ANNONCÉE, jamais silencieuse : un filet qui se tait
# quand il ne passe pas est indiscernable d'un filet qui n'a rien trouvé.
renonce() {
  echo "== Revue non lancée =="
  echo "  $1"
  exit 0
}

# --- Base et diff ------------------------------------------------------------

if [ -z "$BASE" ]; then
  BASE="$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null)"
  BASE="${BASE:-origin/main}"
fi

git rev-parse --verify --quiet "$BASE" > /dev/null 2>&1 \
  || renonce "base « $BASE » introuvable — rien à comparer (précise --base)."

DIFF_RANGE="$BASE...HEAD"
CHANGED="$(git diff --name-only "$DIFF_RANGE" 2>/dev/null)"

[ -n "$CHANGED" ] || renonce "diff vide entre $BASE et HEAD — rien à relire."

# --- Garde-fous de coût ------------------------------------------------------
#
# Ils existent pour que le client sache CE QU'UNE PR LUI COÛTE avant d'activer.
# Un garde-fou franchi n'est pas une erreur : c'est un choix de ne pas dépenser.

if [ -n "$PATHS" ]; then
  # Chemins surveillés : une PR qui n'y touche pas ne déclenche rien.
  if ! printf '%s\n' "$CHANGED" | grep -qE "$PATHS"; then
    renonce "aucun fichier du diff sous les chemins surveillés ($PATHS)."
  fi
fi

nb_files="$(printf '%s\n' "$CHANGED" | grep -c .)"
if [ "$nb_files" -gt "$MAX_FILES" ]; then
  renonce "$nb_files fichiers modifiés (plafond $MAX_FILES) — relis cette PR en session, le coût n'est pas celui d'une revue automatique."
fi

nb_lines="$(git diff --numstat "$DIFF_RANGE" 2>/dev/null | awk '{a+=$1; d+=$2} END {print a+d+0}')"
if [ "$nb_lines" -gt "$MAX_DIFF_LINES" ]; then
  renonce "$nb_lines lignes de delta (plafond $MAX_DIFF_LINES) — relis cette PR en session."
fi

# --- Source d'intention — par POINTEURS ---------------------------------------
#
# On n'invente rien et on ne recopie rien : le brief dit OÙ lire, l'agent lit.
# C'est la même discipline que la commande en session, et c'est ce qui empêche
# ce script de devenir un second contrat à maintenir en parallèle.

intention="aucune"
if [ "$DRY_RUN" -eq 0 ] && command -v gh > /dev/null 2>&1; then
  pr_json="$(gh pr view "$PR" --json body,isDraft,labels 2>/dev/null)" || pr_json=""

  if [ -n "$pr_json" ]; then
    if printf '%s' "$pr_json" | grep -q '"isDraft":true'; then
      renonce "PR en draft — la revue attend qu'elle soit prête."
    fi
    if printf '%s' "$pr_json" | grep -q "\"name\":\"$SKIP_LABEL\""; then
      renonce "label « $SKIP_LABEL » posé sur la PR."
    fi

    intention="description PR #$PR (gh pr view $PR --json body)"
    issue="$(printf '%s' "$pr_json" \
      | grep -oiE '(closes|fixes|resolves) #[0-9]+' | grep -oE '[0-9]+' | head -1)"
    [ -n "$issue" ] && intention="$intention ; issue #$issue (gh issue view $issue)"
  fi
fi

profil_etat="absent"
[ -f "$PROFILE" ] && profil_etat="présent"

# Pas de champ `mode` : l'agent joue ses quatre postures dans le même tour, comme
# le prescrit son contrat en l'absence de `mode`.
BRIEF="$(cat <<EOF
pr=$PR, base=$BASE, diff=git diff $DIFF_RANGE
intention=$intention
profil=$PROFILE ($profil_etat)

Tu tournes en CI, sans humain à qui poser une question. Rends le rapport au
format de ton contrat, et rien d'autre : pas de préambule, pas de conclusion
hors format. Une sortie « aucun finding actionnable » suivie de la section
Couverture est un résultat normal et attendu.
EOF
)"

if [ "$DRY_RUN" -eq 1 ]; then
  echo "== Brief (dry-run — ni agent ni publication) =="
  printf '%s\n' "$BRIEF"
  exit 0
fi

# --- L'agent -----------------------------------------------------------------

[ -f "$CONTRACT" ] || renonce "contrat introuvable : $CONTRACT (le vendoring AAK est-il à jour ?)"
command -v claude > /dev/null 2>&1 || renonce "binaire « claude » introuvable — le job ne peut pas lancer l'agent."

# Le contrat est passé en SYSTEM PROMPT, comme en session où il est celui du
# sous-agent, et comme dans le harnais d'evals. Le passer en message utilisateur
# mesurerait le modèle nu, pas le contrat.
contract_body="$(awk 'NR==1 && $0=="---" { infm=1; next } infm && $0=="---" { infm=0; next } !infm' "$CONTRACT")"

report="$(mktemp)"
# `env -u GH_TOKEN` : l'agent lit du CONTENU DE DIFF, donc du texte qu'un
# contributeur contrôle. Lui laisser hériter d'un jeton `pull-requests: write`
# revient à mettre ce jeton à portée d'une instruction glissée dans un
# commentaire de code. L'agent n'en a aucun besoin — il lit le dépôt déjà
# cloné ; seule la publication, plus bas, parle à GitHub.
if ! env -u GH_TOKEN -u GITHUB_TOKEN claude -p --append-system-prompt "$contract_body" "$BRIEF" > "$report" 2>&1; then
  echo "== Revue non publiée =="
  echo "  l'agent a échoué ; sortie conservée ci-dessous, aucun commentaire posté."
  cat "$report"
  rm -f "$report"
  exit 0
fi

[ -s "$report" ] || { echo "== Revue non publiée =="; echo "  sortie vide."; rm -f "$report"; exit 0; }

# --- Publication — UN commentaire, mis à jour ---------------------------------
#
# Empiler un commentaire par push est le mode d'échec qui apprend à une équipe à
# ignorer un rapport. Le marqueur rend le commentaire retrouvable, donc éditable.

body="$(mktemp)"
{
  printf '%s\n\n' "$MARKER"
  cat "$report"
  printf '\n\n---\n'
  printf '_Revue AAK indépendante, lancée automatiquement. Aucun verdict de merge : la décision reste humaine._\n'
} > "$body"

if command -v gh > /dev/null 2>&1; then
  repo="${GITHUB_REPOSITORY:-$(gh repo view --json nameWithOwner --jq .nameWithOwner 2>/dev/null)}"
  existing="$(gh api "repos/$repo/issues/$PR/comments" --paginate \
    --jq "map(select(.body | contains(\"$MARKER\"))) | .[0].id // empty" 2>/dev/null)"

  if [ -n "$existing" ]; then
    gh api -X PATCH "repos/$repo/issues/comments/$existing" -F body=@"$body" > /dev/null \
      && echo "Rapport mis à jour (commentaire $existing)." \
      || echo "Publication impossible — rapport conservé dans les logs du job."
  else
    gh api -X POST "repos/$repo/issues/$PR/comments" -F body=@"$body" > /dev/null \
      && echo "Rapport publié." \
      || echo "Publication impossible — rapport conservé dans les logs du job."
  fi
else
  echo "gh indisponible — rapport non publié, conservé dans les logs du job :"
  cat "$report"
fi

rm -f "$report" "$body"
exit 0
