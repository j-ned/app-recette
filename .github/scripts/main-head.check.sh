#!/usr/bin/env bash
# Juge `main-head.sh` devant un dépôt distant local : un run dont le SHA est la tête de `main` peut
# déployer, un run dépassé par une fusion plus récente (relance d'un ancien run) ne le peut pas.
#   .github/scripts/main-head.check.sh
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

git init -q --bare "$WORK/remote.git"
git init -q "$WORK/clone"
commit() {
  git -C "$WORK/clone" -c user.name=ci -c user.email=ci@example.invalid \
    commit -q --allow-empty -m "$1"
  git -C "$WORK/clone" rev-parse HEAD
}
git -C "$WORK/clone" checkout -q -b main
OLD="$(commit 'fusion #102')"
git -C "$WORK/clone" push -q "$WORK/remote.git" main
NEW="$(commit 'fusion #103')"

judge() {
  : >"$WORK/output"
  env -i PATH="$PATH" HOME="$WORK" MAIN_REMOTE="$WORK/remote.git" GITHUB_OUTPUT="$WORK/output" \
    "$HERE/main-head.sh" "$1" 2>&1
}
expect_output() {
  local sha="$1" expected="$2" log
  log="$(judge "$sha")" || { echo "échec inattendu pour $sha : $log" >&2; exit 1; }
  grep -qx "current=$expected" "$WORK/output" ||
    { echo "current=$expected attendu pour $sha, reçu : $(cat "$WORK/output") ($log)" >&2; exit 1; }
}

# Le run de la tête de main déploie.
expect_output "$OLD" true

# Une fusion plus récente arrive : relancer l'ancien run ne déploie plus, et le dit.
git -C "$WORK/clone" push -q "$WORK/remote.git" main
expect_output "$OLD" false
grep -q "dépassé" <<<"$(judge "$OLD")" || { echo "le saut n'est pas annoncé" >&2; exit 1; }
expect_output "$NEW" true

# Sans tête lisible, la garde échoue plutôt que de déployer ou de sauter en silence.
if log="$(env -i PATH="$PATH" HOME="$WORK" MAIN_REMOTE="$WORK/absent.git" GITHUB_OUTPUT="$WORK/output" \
  "$HERE/main-head.sh" "$NEW" 2>&1)"; then
  echo "succès annoncé sans tête de main lisible : $log" >&2
  exit 1
fi

# Un SHA absent ou mal formé est refusé.
for bad in "" "main" "abc"; do
  if log="$(judge "$bad")"; then
    echo "SHA « $bad » accepté : $log" >&2
    exit 1
  fi
done

echo "main-head.sh : garde de déploiement éprouvée"
