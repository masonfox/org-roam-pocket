#!/usr/bin/env bash
# The CI browser jobs (`e2e-shard`, `web-shell-shard`) run inside the Playwright image, which
# already holds the browsers and their system packages: no apt and no browser
# download on the runner (ci-pipeline spec, "Browser jobs use the pinned image").
#
#   PLAYWRIGHT_IMAGE=<ref> playwright-container.sh pull          pull, with retries
#   PLAYWRIGHT_IMAGE=<ref> playwright-container.sh run <cmd...>  run <cmd> in $PWD
set -euo pipefail
: "${PLAYWRIGHT_IMAGE:?PLAYWRIGHT_IMAGE is not set}"

case "${1:-}" in
  pull)
    # Worst case 3 x (140 + 5) s + 2 x 10 s = 455 s, inside the step's 8 minutes.
    for attempt in 1 2 3; do
      if timeout --kill-after=5 140 docker pull "$PLAYWRIGHT_IMAGE"; then
        exit 0
      fi
      echo "::warning::pull attempt $attempt of 3 failed or timed out"
      if [ "$attempt" -lt 3 ]; then sleep 10; fi
    done
    echo "::error::could not pull $PLAYWRIGHT_IMAGE"
    exit 1
    ;;
  run)
    shift
    # The runner's Node (setup-node, .nvmrc) goes first on PATH: the image ships a
    # newer major than the app's.
    node_home="$(dirname "$(dirname "$(command -v node)")")"
    # The runner's user, so files written to the checkout stay the runner's.
    # --pull=never: only the `pull` step, which has a time limit, downloads.
    # Host network: in a bridge network `localhost` can bind ::1 while Node's
    # fetch resolves only 127.0.0.1 (sidebar-rail.spec.ts failed that way).
    exec docker run --rm --init --ipc=host --network=host --pull=never \
      --user "$(id -u):$(id -g)" -e CI -e HOME=/tmp \
      -v "$node_home:/opt/node:ro" \
      -e PATH=/opt/node/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
      -v "$PWD:$PWD" -w "$PWD" "$PLAYWRIGHT_IMAGE" "$@"
    ;;
  *)
    echo "usage: $0 pull | run <command...>" >&2
    exit 2
    ;;
esac
