#!/usr/bin/env bash
# AAK — hook `PostToolUse` : collecte terrain des verdicts de gate.
#
# POURQUOI UN HOOK, ET PAS L'AGENT
# Un agent à qui l'on demande de journaliser ses propres métriques produit du
# DÉCLARATIF : il journalise quand il y pense, ce qu'il croit avoir fait. Le
# hook, lui, lit l'artefact réellement écrit. C'est la différence entre une
# statistique et une intention.
#
# CE QUE ÇA RÉPOND
# Le corpus d'eval mesure la gate sur des cas figés ; il ne dit rien de l'usage
# réel. Une seule question compte ici : **quelles règles se déclenchent
# vraiment ?** Une règle qui ne fire jamais en production sur des mois est une
# candidate à l'ablation — et sans ce journal, on ne le saura jamais.
#
# CE QUE ÇA N'EST PAS
# Pas de la télémétrie : le fichier reste dans le dépôt du client, personne ne
# le remonte. Pas non plus une mesure de qualité — un verdict n'est pas une
# vérité terrain. La vérité terrain, ce sont les ÉCHAPPÉS
# (`aak-escape-rate.sh`), qui eux exigent un humain.
#
# JOURNAL : `.claude/.aak-metrics.jsonl`, une ligne JSON par verdict observé.
#
# Fail-open assumé, comme `aak-spec-guard.sh` : ce hook ne bloque JAMAIS (exit 0
# systématique). Une collecte de métriques qui casse une session serait une
# inversion complète du rapport coût/bénéfice.

set -uo pipefail

JOURNAL="${AAK_METRICS_FILE:-.claude/.aak-metrics.jsonl}"
SPEC_PATH_PATTERN="${AAK_SPEC_PATH_PATTERN:-(^|/)specs?/}"

payload="$(cat)"

if command -v jq > /dev/null 2>&1; then
  file_path="$(printf '%s' "$payload" | jq -r '.tool_input.file_path // empty' 2>/dev/null)"
else
  file_path="$(printf '%s' "$payload" \
    | sed -n 's/.*"file_path"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -1)"
fi

[ -n "${file_path:-}" ] || exit 0
case "$file_path" in *.md) : ;; *) exit 0 ;; esac
printf '%s' "$file_path" | grep -qE "$SPEC_PATH_PATTERN" || exit 0
[ -f "$file_path" ] || exit 0

# Rien à mesurer tant qu'aucun verdict n'est posé.
grep -q '^\*\*Verdict\*\*' "$file_path" 2>/dev/null || exit 0

field() {
  grep -m1 -F "$1" "$file_path" 2>/dev/null \
    | sed -e 's/.*: *//' -e 's/[[:space:]]*$//' -e 's/["\\]/ /g' \
    | cut -c1-80
}

verdict="$(grep -oE 'APPROVED|REJECTED' "$file_path" | head -1)"
[ -n "$verdict" ] || exit 0

points="$(grep -cE '^[0-9]+\. ' "$file_path" 2>/dev/null)"; points="${points:-0}"

mkdir -p "$(dirname "$JOURNAL")" 2>/dev/null || exit 0

printf '{"ts":"%s","spec":"%s","verdict":"%s","points":%s,"gates":"%s","checks":"%s","verify":"%s","mutation":"%s"}\n' \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  "$(printf '%s' "$file_path" | sed 's/["\\]/ /g')" \
  "$verdict" \
  "$points" \
  "$(field '**Gates CI locaux**')" \
  "$(field '**Checks mécaniques**')" \
  "$(field '**Preuve de verify runtime**')" \
  "$(field '**Score de mutation**')" \
  >> "$JOURNAL" 2>/dev/null

exit 0
