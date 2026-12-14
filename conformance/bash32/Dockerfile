# Node 24 with bash 3.2.57, the /bin/bash that macOS ships, for running the
# run-local.sh tests under it in CI (conformance job). bash:3.2 is Alpine-built
# like node:24-alpine, so its binary runs there with ncurses-libs.
FROM bash:3.2@sha256:c96e207d53f6a1cd1758e53319fb534940b0715547f0db50b498e36db743015a AS bash32
FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4
RUN apk add --no-cache ncurses-libs
COPY --from=bash32 /usr/local/bin/bash /usr/local/bin/bash
RUN [ "$(bash -c 'echo "${BASH_VERSINFO[0]}.${BASH_VERSINFO[1]}"')" = "3.2" ]
