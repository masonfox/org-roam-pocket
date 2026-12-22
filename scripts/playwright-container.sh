#!/usr/bin/env bash
# The CI browser jobs (`e2e`, `web-shell`) run inside the Playwright image, which
# already holds the browsers and their system packages: no apt and no browser
# download on the runner (ci-pipeline spec, "Browser jobs use the pinned image").
#
#   PLAYWRIGHT_IMAGE=<ref> playwright-container.sh pull          pull, with retries
#   PLAYWRIGHT_IMAGE=<ref> playwright-container.sh run <cmd...>  run <cmd> in $PWD
set -euo pipefail
: "${PLAYWRIGHT_IMAGE:?PLAYWRIGHT_IMAGE is not set}"

case "${1:-}" in
  pull)
    # Three attempts of at most 150 s fit inside the step's 8-minute limit.
    for attempt in 1 2 3; do
      if timeout --kill-after=5 150 docker pull "$PLAYWRIGHT_IMAGE"; then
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
    # The runner's user, so files written to the checkout stay the runner's.
    # --pull=never: only the `pull` step, which has a time limit, downloads.
    exec docker run --rm --init --ipc=host --pull=never \
      --user "$(id -u):$(id -g)" -e CI -e HOME=/tmp \
      -v "$PWD:$PWD" -w "$PWD" "$PLAYWRIGHT_IMAGE" "$@"
    ;;
  *)
    echo "usage: $0 pull | run <command...>" >&2
    exit 2
    ;;
esac
