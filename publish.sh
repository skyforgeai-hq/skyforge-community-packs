#!/usr/bin/env bash
# For maintainers. Publishes what was merged into submissions/, and signs the list.
#   ./publish.sh --publisher acme alice   gives the name "acme" to the GitHub user alice
#   ./publish.sh                          publishes everything in submissions/
# From a checkout of SkyForge: SKYFORGE_REPO=~/skyforge ./publish.sh
set -euo pipefail
cd "$(dirname "$0")"
if [ "${1:-}" = "--publisher" ]; then
  [ $# -eq 3 ] || { echo "Usage: ./publish.sh --publisher <name> <github user>"; exit 1; }
  node -e '
    const fs = require("fs"), [name, user] = process.argv.slice(1), all = JSON.parse(fs.readFileSync("publishers.json", "utf-8"))
    if (!/^[a-z0-9][a-z0-9-]{0,38}$/.test(name) || !/^[A-Za-z0-9-]{1,39}$/.test(user)) { console.error("That is not a publisher name and a GitHub user."); process.exit(1) }
    all[name] = [...new Set([...(all[name] ?? []), user])]
    fs.writeFileSync("publishers.json", JSON.stringify(Object.fromEntries(Object.entries(all).sort()), null, 2) + "\n")
    console.log(name + " belongs to " + all[name].join(", "))' "$2" "$3"
  exit
fi
key="${SKYFORGE_PACKS_KEY:-$HOME/.skyforge-keys/packs.pem}"
[ -f "$key" ] || { echo "No signing key at $key. Set SKYFORGE_PACKS_KEY to where it is."; exit 1; }
sky() {
  if [ -n "${SKYFORGE_REPO:-}" ]; then bun run --cwd "$SKYFORGE_REPO/packages/opencode" --conditions=browser src/index.ts "$@"; else skyforge "$@"; fi
}
shopt -s nullglob
for pack in submissions/*.skyforge; do
  name="$(basename "$pack")"; publisher="${name%%.*}"
  node -e 'process.exit(Object.hasOwn(JSON.parse(require("fs").readFileSync("publishers.json", "utf-8")), process.argv[1]) ? 0 : 1)' "$publisher" ||
    { echo "$name: nobody has the publisher name \"$publisher\" yet. First: ./publish.sh --publisher $publisher <github user>"; exit 1; }
done
# The same checks as on the pull request, again: a pull request could have changed its own, or been merged without them
for pack in submissions/*.skyforge; do
  publisher="$(basename "$pack")"; publisher="${publisher%%.*}"
  owner="$(node -e 'console.log(JSON.parse(require("fs").readFileSync("publishers.json", "utf-8"))[process.argv[1]][0])' "$publisher")"
  echo "Checking $pack"
  echo "$pack" | GITHUB_STEP_SUMMARY= node scripts/check.mjs . . "$owner" || { echo "Nothing was published."; exit 1; }
done
for pack in submissions/*.skyforge; do
  sky pack registry add "$PWD/$pack" "$PWD/public/community"
  rm "$pack"
done
sky pack registry index "$PWD/public/community" --key "$key"
node scripts/check-list.mjs .
echo
echo "Now commit, push and merge. The site reads it from GitHub: live in about 5 minutes, without a deploy."
