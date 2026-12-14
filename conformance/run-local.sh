#!/usr/bin/env bash
# Run the conformance comparison over a real notes checkout, printing COUNTS ONLY
# (no titles, IDs, paths or link targets). Local use only: never commit the output.
#
# usage: conformance/run-local.sh <notes-dir> [org-roam.db]
#        conformance/run-local.sh --notes-dir <notes-dir> [--db <org-roam.db>] [--db-root <dir>]
#                                 [--no-oracle] [--image <tag>] [--no-build]
#
# <notes-dir> is mounted read-only into the oracle container, which indexes a copy.
# org-roam.db (for example the one Emacs keeps) is opened read-only; when given,
# both indexes are also compared with it. Requires Node 24+, npm ci, and Docker
# (unless --no-oracle).
set -euo pipefail
# Physical paths (pwd -P): bash takes a logical $PWD from the environment when it
# names the same directory, so plain pwd can return a symlinked or differently
# cased path that no longer equals the real path node gives import.meta.url.
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$(cd "$here/.." && pwd -P)"

usage() { sed -n '5,7p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }

args=()
if [ $# -eq 0 ]; then usage; fi
if [[ "$1" == --* ]]; then
  for a in "$@"; do
    if [ "$a" = "--details" ]; then
      echo "run-local.sh: --details is not allowed here (counts only)" >&2
      exit 2
    fi
  done
  args=("$@")
else
  [ $# -le 2 ] || usage
  args=(--notes-dir "$1")
  if [ $# -eq 2 ]; then args+=(--db "$2"); fi
fi

# Run the repository's own tsx with node directly: no npx lookup, no dependence
# on the caller's cwd (relative paths stay relative to it), and the workspace
# package resolved through conformance/tsconfig.json paths rather than the
# node_modules link.
tsx="$root/node_modules/tsx/dist/cli.mjs"
if [ ! -f "$tsx" ]; then
  echo "run-local.sh: tsx not found; run 'npm ci' in the repository root first" >&2
  exit 2
fi
node=node
winpath() { printf '%s' "$1"; }
if ! command -v node >/dev/null 2>&1; then
  # WSL bash (what a bare `bash` can be from cmd on Windows) seeing only the
  # Windows node.exe through interop: hand it Windows paths.
  if command -v node.exe >/dev/null 2>&1 && command -v wslpath >/dev/null 2>&1; then
    node=node.exe
    winpath() { wslpath -w "$1"; }
  else
    echo "run-local.sh: node not found on PATH (Node 24+ is required)" >&2
    exit 2
  fi
fi
exec "$node" "$(winpath "$tsx")" --tsconfig "$(winpath "$root/conformance/tsconfig.json")" \
  "$(winpath "$root/conformance/src/run.ts")" "${args[@]}"
