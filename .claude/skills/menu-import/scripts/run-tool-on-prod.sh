#!/usr/bin/env bash
# Runs ONE src/tools/*.ts tool against PRODUCTION without a release - the trick scripts/upload-dish-photos.sh uses, made generic:
# esbuild transpiles the tool (no bundling), its imports are pointed at the code already deployed in the container (/app/dist/src, /app/node_modules),
# the file (plus an optional folder of pictures) is streamed into the container's /tmp (its root filesystem is read-only), and node runs it there.
# The tool itself decides plan vs write: without --apply our tools only print the plan.
#
#   run-tool-on-prod.sh src/tools/seed-foo-menu-2026-12.ts                         # plan
#   run-tool-on-prod.sh src/tools/seed-foo-menu-2026-12.ts --apply                 # write
#   run-tool-on-prod.sh src/tools/set-restaurant-photo.ts --files ../DS-backups/foo -- --restaurant foo --file /tmp/ds-tool/files/logo.webp --logo
#   DRY=1 run-tool-on-prod.sh src/tools/x.ts        # only print the rewritten JS, no ssh
#
# --files <dir> copies the pictures (webp/jpg/jpeg/png) of <dir> to /tmp/ds-tool/files in the container; everything after "--" (or after the
# tool path when --files is not used) goes to the tool. Imports of "./x.js" must be tools that are already deployed (/app/dist/src/tools);
# a new helper file has to ship with a normal release first. Needs: ssh alias ds-staging, npx esbuild (DS node_modules).
set -euo pipefail
TOOL=${1:?path to src/tools/<name>.ts}; shift
FILES=""
if [ "${1:-}" = "--files" ]; then FILES=${2:?folder}; shift 2; [ "${1:-}" = "--" ] && shift; fi
C=ds-prod-backend-1
ROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
NAME=$(basename "$TOOL" .ts)

(cd "$ROOT" && npx esbuild "$TOOL" --format=esm --platform=node --target=node20 --outfile="$WORK/$NAME.js" --log-level=warning)
# ../lib/db.js -> /app/dist/src/lib/db.js ; ./x.js -> /app/dist/src/tools/x.js ; sharp -> its CJS entry (bare names do not resolve from /tmp)
sed -i -E \
  -e 's#from "\.\./([^"]+)"#from "/app/dist/src/\1"#g' \
  -e 's#from "\./([^"]+)"#from "/app/dist/src/tools/\1"#g' \
  -e 's#from "sharp"#from "/app/node_modules/sharp/dist/index.cjs"#g' "$WORK/$NAME.js"
BARE=$(grep -oE 'from "[^"./][^"]*"' "$WORK/$NAME.js" | grep -vE 'from "(node:|/app/)' || true)
[ -z "$BARE" ] || { echo "unresolved package imports (add a rewrite for them first):"; echo "$BARE"; exit 1; }

if [ "${DRY:-0}" = 1 ]; then cat "$WORK/$NAME.js"; exit 0; fi

echo '{"type":"module"}' > "$WORK/package.json"
mkdir "$WORK/files"
if [ -n "$FILES" ]; then
  find "$FILES" -maxdepth 1 -type f \( -iname '*.webp' -o -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' \) -exec cp {} "$WORK/files/" \;
  echo "files: $(ls "$WORK/files" | wc -l)"
fi
tar -C "$WORK" -cf "$WORK/bundle.tar" "$NAME.js" package.json files
ARGS=$(printf ' %q' "$@")
ssh ds-staging "docker exec -i $C sh -c 'rm -rf /tmp/ds-tool && mkdir -p /tmp/ds-tool && tar -xf - -C /tmp/ds-tool' && docker exec -w /app $C node /tmp/ds-tool/$NAME.js$ARGS" < "$WORK/bundle.tar"
