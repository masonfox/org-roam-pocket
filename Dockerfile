# org-roam-pocket production image (task 2.6; deployment spec, design D11).
# Build stages: `deps` installs the workspace, `build` bundles the API with esbuild
# and `web` builds the PWA with Vite (the two run in parallel). The runtime stage is Node on Alpine
# with git and openssh-client, GitHub's host keys pinned from the repository,
# running as the unprivileged `node` user. No notes, indexes or keys are copied:
# the build context is an allow-list (.dockerignore).
FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS deps
WORKDIR /src
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/org/package.json packages/org/
COPY conformance/package.json conformance/
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY packages/org/src packages/org/src

FROM deps AS build
COPY apps/api/build.mjs apps/api/
COPY apps/api/src apps/api/src
RUN npm run build -w @org-roam-pocket/api

# The PWA (batch 14 follow-up): served from /app/public by the API (apps/api/src/static.ts).
FROM deps AS web
COPY apps/web/index.html apps/web/vite.config.ts apps/web/vite.shared.ts apps/web/build-info.ts \
     apps/web/sw-plugin.ts apps/web/tsconfig.json apps/web/tsconfig.node.json apps/web/
COPY apps/web/scripts/api-proxy.ts apps/web/scripts/
COPY apps/web/src apps/web/src
# Manifest, favicon and icons (served by apps/api/src/static.ts).
COPY apps/web/public apps/web/public
# The commit the PWA names in Settings > About (pocket-real-version; CI passes github.sha).
# Empty or not a hex SHA: the build reports `dev` (the context has no .git).
# Declared after the COPYs so only this stage's build step depends on it.
ARG COMMIT_SHA=
RUN npm run build -w @org-roam-pocket/web

FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4
# The runtime needs only node: remove the package managers so they cannot run
# in the container (the bytes stay in the base layer).
RUN apk add --no-cache git openssh-client tini \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-* \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && install -d -o node -g node -m 700 /data
# Pinned host keys (verified against GitHub's published fingerprints by
# apps/api/test/known-hosts.test.ts); never fetched with ssh-keyscan.
COPY deploy/github_known_hosts /etc/ssh/ssh_known_hosts
WORKDIR /app
COPY --from=build /src/apps/api/dist/server.mjs /app/server.mjs
# The app page, the service worker (batch 11) and the hashed assets only (not the component stories page).
COPY --from=web /src/apps/web/dist/index.html /app/public/index.html
COPY --from=web /src/apps/web/dist/sw.js /app/public/sw.js
COPY --from=web /src/apps/web/dist/assets /app/public/assets
# The install files: manifest, favicon, home-screen icon and icons/ (branding).
COPY --from=web /src/apps/web/dist/manifest.webmanifest /src/apps/web/dist/favicon.ico /src/apps/web/dist/apple-touch-icon.png /app/public/
COPY --from=web /src/apps/web/dist/icons /app/public/icons
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=8080 \
    SSH_KNOWN_HOSTS_FILE=/etc/ssh/ssh_known_hosts \
    NOTES_DEPLOY_KEY_FILE=/run/secrets/notes_deploy_key
USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/healthz" || exit 1
# Run with a restart policy (--restart unless-stopped): the server exits 1 on
# purpose when a note it created on the remote cannot be applied to its checkout,
# and the startup pull of the restarted container takes it (batch 8, review round 7).
# OCI labels (task 14.2). `source` links the GHCR package to the repository; the
# publish workflow adds `revision` and `created`.
LABEL org.opencontainers.image.source="https://github.com/masonfox/org-roam-pocket" \
      org.opencontainers.image.title="org-roam-pocket" \
      org.opencontainers.image.description="Self-hosted PWA for reading and editing org-roam notes from a phone"
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "/app/server.mjs"]
