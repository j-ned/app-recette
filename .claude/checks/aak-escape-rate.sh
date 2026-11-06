#!/usr/bin/env bash
# AAK — taux d'échappement : gagner le droit de relire moins.
#
# LE PROBLÈME
# « Je ne relis presque plus le code produit » est un état qu'on ATTEINT, pas
# qu'on décrète. Le décréter, c'est parier ; le mesurer, c'est savoir. Ce script
# tient la mesure : combien de défauts ont franchi la gate, sur combien de PR.
#
# LA BOUCLE
#   1. tu relis en profondeur 1 PR sur N, TIRÉE AU HASARD — pas celles qui
#      t'inquiètent : sinon tu ne mesures que ton anxiété, et l'échantillon est
#      biaisé vers ce que tu soupçonnais déjà ;
#   2. tout défaut trouvé en aval (par toi, par la prod, par un client) que la
#      gate a laissé passer est un ÉCHAPPÉ — tu l'ajoutes au journal ;
#   3. taux sous ton seuil sur assez de PR ⇒ tu montes N (tu relis moins).
#      Au-dessus ⇒ tu redescends N (tu relis plus).
#
# CHAQUE ÉCHAPPÉ PAIE DEUX FOIS
# Un échappé qui ne produit qu'une correction est une occasion perdue. S'il est
# mécanisable, il devient un check déterministe ; sinon, une règle de profil ou
# un motif d'archéologie. La colonne `action` du journal le trace, et ce script
# refuse de considérer comme traité un échappé mécanisable resté sans action.
#
# JOURNAL — `.claude/aak-escapes.tsv`, une ligne par échappé, colonnes TAB :
#   date        AAAA-MM-JJ
#   ref         PR, commit ou ticket
#   severite    bloquant | majeur | mineur
#   mecanisable oui | non
#   action      la couverture ajoutée, ou `aucune`
#
# En-tête (ligne commençant par `#`) et lignes vides ignorés.
#
# Usage  : aak-escape-rate.sh [--journal <fichier>] --pr-total <n> [--seuil <pct>]
# Sortie : taux, verdict de palier, et les échappés non traités.
# Exit   : 0 sous le seuil · 1 au-dessus ou échappés non traités · 2 usage.

set -uo pipefail

JOURNAL=".claude/aak-escapes.tsv"
PR_TOTAL=""
SEUIL=5

while [ $# -gt 0 ]; do
  case "$1" in
    --journal)  JOURNAL="${2:-}"; shift 2 ;;
    --pr-total) PR_TOTAL="${2:-}"; shift 2 ;;
    --seuil)    SEUIL="${2:-}"; shift 2 ;;
    -h|--help)
      echo "Usage : aak-escape-rate.sh [--journal <f>] --pr-total <n> [--seuil <pct>]"
      exit 0 ;;
    *) echo "option inconnue : $1" >&2; exit 2 ;;
  esac
done

[ -n "$PR_TOTAL" ] || { echo "--pr-total est requis (nombre de PR mergées sur la période)" >&2; exit 2; }
case "$PR_TOTAL" in ''|*[!0-9]*) echo "--pr-total doit être un entier" >&2; exit 2 ;; esac
[ "$PR_TOTAL" -gt 0 ] || { echo "--pr-total doit être > 0" >&2; exit 2; }

if [ ! -f "$JOURNAL" ]; then
  echo "✗ journal introuvable : $JOURNAL" >&2
  echo "  Créer le fichier avec l'en-tête :" >&2
  printf '  # date\\tref\\tseverite\\tmecanisable\\taction\n' >&2
  exit 2
fi

total=0
bloquants=0
non_traites=0
NON_TRAITES_LIST=""

while IFS="$(printf '\t')" read -r date ref severite mecanisable action; do
  case "${date:-}" in ''|\#*) continue ;; esac
  total=$((total + 1))
  [ "${severite:-}" = "bloquant" ] && bloquants=$((bloquants + 1))

  # Un échappé mécanisable sans couverture ajoutée est une leçon jetée : le même
  # défaut repassera, et le taux ne baissera jamais pour cette classe-là.
  if [ "${mecanisable:-}" = "oui" ] && { [ -z "${action:-}" ] || [ "${action:-}" = "aucune" ]; }; then
    non_traites=$((non_traites + 1))
    NON_TRAITES_LIST="$NON_TRAITES_LIST
  ✗ ${date} ${ref} — mécanisable mais action « aucune » : leçon non capitalisée"
  fi
done < "$JOURNAL"

# Taux en pour-mille puis affichage en pourcentage à une décimale (pas de bc).
taux_x10=$(( total * 1000 / PR_TOTAL ))
entier=$(( taux_x10 / 10 ))
dec=$(( taux_x10 % 10 ))

echo "== Taux d'échappement =="
echo "  $total échappé(s) sur $PR_TOTAL PR  →  ${entier}.${dec} %  (seuil ${SEUIL} %)"
echo "  dont bloquants : $bloquants"

status=0

echo
echo "== Palier =="
if [ "$bloquants" -gt 0 ]; then
  echo "  ⛔ $bloquants échappé(s) BLOQUANT(s) : ne monte pas de palier."
  echo "     Un défaut bloquant qui franchit la gate se traite avant toute réduction de relecture."
  status=1
elif [ "$taux_x10" -lt $(( SEUIL * 10 )) ]; then
  echo "  ✅ sous le seuil : tu peux relire moins souvent (augmente N d'un cran, pas de deux)."
  echo "     Un palier à la fois se mesure ; deux d'un coup ne se mesurent pas."
else
  echo "  ⚠️  pas sous le seuil : relis plus souvent (diminue N) jusqu'à repasser dessous."
  status=1
fi

echo
echo "== Capitalisation des échappés =="
if [ "$non_traites" -eq 0 ]; then
  echo "  ✓ tout échappé mécanisable a produit une couverture."
else
  echo "  $non_traites échappé(s) mécanisable(s) sans couverture ajoutée :"
  printf '%s\n' "$NON_TRAITES_LIST" | grep '✗'
  echo
  echo "  Un échappé mécanisable doit devenir un check déterministe, une règle de"
  echo "  lint ou un motif de profil. Sinon le même défaut repassera, et le taux"
  echo "  ne baissera jamais pour cette classe-là."
  status=1
fi

exit "$status"
