#!/usr/bin/env bash
# AAK — hook `PostToolUse` : valide le contrat de spec à chaque écriture.
#
# POURQUOI UN HOOK PLUTÔT QU'UNE RÈGLE DE PROMPT
# Les contrats disent « **Jamais** approuver sans preuve de verify runtime »,
# « la confirmation RED cite X failed / Y total ». Une interdiction en prompt est
# une supplique : elle tient tant que l'agent la relit. Un hook est un mur — il
# s'exécute, que l'agent y ait pensé ou non.
#
# POURQUOI IL VALIDE L'ARTEFACT ET NON L'ACTEUR
# Le payload d'un hook porte `session_id`, `transcript_path`, `cwd`,
# `hook_event_name`, `permission_mode`, `tool_name`, `tool_input` — mais AUCUN
# champ identifiant le sous-agent courant. Impossible, donc, d'écrire « si c'est
# `qa`, alors… » sans parser le transcript (fragile, dépendant de la version).
# On valide donc ce qui est écrit, pas qui l'écrit : la spec est le contrat
# partagé, et sa forme se vérifie sans savoir de qui elle vient.
#
# COMPORTEMENT
# Sur toute écriture d'un `.md` sous un répertoire de specs, lance
# `aak-spec-lint.sh`. Violation ⇒ exit 2 + détail sur stderr : Claude Code rend
# la main à l'agent avec le message, qui corrige avant de poursuivre.
#
# FAIL-OPEN ASSUMÉ : payload illisible, spec-lint absent ou fichier hors specs
# ⇒ exit 0 silencieux. Un hook qui piège une session sur un défaut d'outillage
# coûte plus qu'il ne rapporte. Les défauts d'outillage se disent sur stderr.
#
# Installation : cf. `.claude/checks/README.md` (bloc `hooks` de settings.json).

set -uo pipefail

HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
SPEC_LINT="$HOOK_DIR/../checks/aak-spec-lint.sh"

# Répertoires reconnus comme portant des specs (motif ERE sur le chemin).
SPEC_PATH_PATTERN="${AAK_SPEC_PATH_PATTERN:-(^|/)specs?/}"

payload="$(cat)"

# Extraction du chemin écrit. `jq` si disponible (robuste aux échappements),
# sinon repli sed — aucune des deux n'est garantie chez le client.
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

if [ ! -x "$SPEC_LINT" ]; then
  echo "aak-spec-guard : $SPEC_LINT introuvable ou non exécutable — contrat de spec NON vérifié." >&2
  exit 0
fi

report="$("$SPEC_LINT" "$file_path" 2>&1)"
status=$?

[ "$status" -eq 0 ] && exit 0

# exit 2 : Claude Code renvoie stderr à l'agent, qui corrige avant de continuer.
{
  echo "Le contrat de spec n'est pas tenu pour $file_path."
  echo "Corrige les points ci-dessous dans la spec avant de poursuivre :"
  echo
  printf '%s\n' "$report" | grep '✗'
  echo
  echo "(garde-fou AAK aak-spec-guard ; détail complet : $SPEC_LINT $file_path)"
} >&2
exit 2
