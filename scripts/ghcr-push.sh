#!/usr/bin/env bash
# The `publish` job's GHCR pushes (deployment spec, "Publish pushes are
# retried"): a push can fail with a transient `unknown blob`. Pushing the same
# local image again is safe: layers already there are skipped.
#
#   ghcr-push.sh <ref>                            push, with retries
#   REQUIRE_MAIN_HEAD=<sha> ghcr-push.sh <ref>    push only while <sha> heads main
set -euo pipefail
ref="${1:?usage: ghcr-push.sh <ref>}"
want="${REQUIRE_MAIN_HEAD:-}"

for attempt in 1 2 3; do
  echo "push attempt $attempt of 3: $ref"
  head="$want"
  # Read before every attempt: main can move while a retry waits.
  if [ -n "$want" ]; then
    head="$(git ls-remote origin refs/heads/main | cut -f1)" || head=''
  fi
  if [ -n "$want" ] && [ -z "$head" ]; then
    echo "::warning::push attempt $attempt of 3: could not read the head of main"
  elif [ "$head" != "$want" ]; then
    echo "main is now at $head, not $want: $ref not pushed (the newer run publishes it)"
    exit 0
  elif docker push "$ref"; then
    echo "pushed $ref on attempt $attempt of 3"
    exit 0
  else
    echo "::warning::push attempt $attempt of 3 failed: $ref"
  fi
  if [ "$attempt" -lt 3 ]; then
    delay=$((attempt == 1 ? 5 : 15))
    echo "retrying in ${delay}s"
    sleep "$delay"
  fi
done
echo "::error::could not push $ref"
exit 1
