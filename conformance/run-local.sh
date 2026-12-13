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
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"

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

cd "$root"
exec npx --no-install tsx conformance/src/run.ts "${args[@]}"
