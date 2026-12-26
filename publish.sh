#!/usr/bin/env bash
# For maintainers, after merging the packs you accept: checks each one again, signs the list, and pushes a branch for
# the pull request. If anything fails, everything is put back.
#   ./publish.sh                          publishes everything in submissions/
#   ./publish.sh --publisher acme alice   also lets the GitHub user alice publish as "acme"
# From a checkout of SkyForge: SKYFORGE_REPO=~/skyforge ./publish.sh
set -euo pipefail
cd "$(dirname "$0")"
stop() { echo "$1" >&2; exit 1; }
owner() { node -p 'JSON.parse(require("fs").readFileSync("publishers.json", "utf-8"))[process.argv[1]]?.[0] ?? ""' "$1"; }
allow() {
  node -e '
    const fs = require("fs"), [name, user] = process.argv.slice(1), all = JSON.parse(fs.readFileSync("publishers.json", "utf-8"))
    if (!/^[a-z0-9][a-z0-9-]{0,38}$/.test(name) || !/^[A-Za-z0-9-]{1,39}$/.test(user)) { console.error("That is not a publisher name and a GitHub user."); process.exit(1) }
    all[name] = [...new Set([...(all[name] ?? []), user])]
    fs.writeFileSync("publishers.json", JSON.stringify(Object.fromEntries(Object.entries(all).sort()), null, 2) + "\n")
    console.log(name + " belongs to " + all[name].join(", "))' "$1" "$2"
}
sky() {
  if [ -n "${SKYFORGE_REPO:-}" ]; then bun run --cwd "$SKYFORGE_REPO/packages/opencode" --conditions=browser src/index.ts "$@"; else skyforge "$@"; fi
}

[ -z "$(git status --porcelain)" ] || stop "There are other changes in this folder. Commit them or undo them first (git status shows them)."
key="${SKYFORGE_COMMUNITY_KEY:-$HOME/.skyforge-keys/community-packs.pem}"
[ -f "$key" ] || stop "No signing key at $key. Only a maintainer can publish."
git checkout -q main
git pull -q --ff-only
branch="publish/$(date +%Y-%m-%d-%H%M%S)"
git checkout -q -b "$branch"
back() {
  git reset -q --hard && git clean -fdq public submissions && git checkout -q main && git branch -q -D "$branch"
  echo "Nothing was published, and everything is as it was." >&2
}
trap back EXIT

if [ "${1:-}" = "--publisher" ]; then
  [ $# -eq 3 ] || stop "Usage: ./publish.sh --publisher <name> <github user>"
  allow "$2" "$3"
elif [ $# -gt 0 ]; then
  stop "Usage: ./publish.sh, or ./publish.sh --publisher <name> <github user>"
fi

shopt -s nullglob
packs=(submissions/*.skyforge)
[ ${#packs[@]} -gt 0 ] || [ -n "$(git status --porcelain)" ] || stop "No packs in submissions/. Merge a pull request with a pack first."
for pack in ${packs[@]+"${packs[@]}"}; do
  name="$(basename "$pack")"
  publisher="${name%%.*}"
  if [ -z "$(owner "$publisher")" ]; then
    # "Merge pull request #7 from alice/main": who sent it
    sender="$(git log -1 --first-parent -m --format=%s -- "$pack" | sed -nE 's/^Merge pull request #[0-9]+ from ([A-Za-z0-9-]+)\/.*/\1/p')"
    echo
    echo "$name comes from a new publisher. The name \"$publisher\" will belong to one GitHub user."
    read -r -p "GitHub user${sender:+ [$sender]}: " answer
    [ -n "${answer:-$sender}" ] || stop "No user given."
    allow "$publisher" "${answer:-$sender}"
  fi
  # The same checks as on the pull request, in case it was merged without them
  echo "Checking $name"
  echo "$pack" | GITHUB_STEP_SUMMARY= node scripts/check.mjs . . "$(owner "$publisher")"
done
for pack in ${packs[@]+"${packs[@]}"}; do
  sky pack registry add "$PWD/$pack" "$PWD/public/community"
  rm "$pack"
done
sky pack registry index "$PWD/public/community" --key "$key"
node scripts/check-list.mjs .

git add -A
[ ${#packs[@]} -gt 0 ] && message="feat: publish $(for p in "${packs[@]}"; do basename "$p" .skyforge; done | paste -sd, - | sed 's/,/, /g')" || message="chore: publisher $2"
git commit -q -m "$message"
git push -q -u origin "$branch"
trap - EXIT
git checkout -q main
echo
echo "Signed and pushed. Create the pull request and merge it. It's live about 5 minutes later:"
echo "https://github.com/skyforgeai-hq/skyforge-community-packs/compare/main...$branch?expand=1"
