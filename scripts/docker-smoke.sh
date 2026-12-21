#!/usr/bin/env bash
# Smoke test for the production image (task 2.6), used by the `docker-build` CI job.
#   scripts/docker-smoke.sh <image>
# Checks: the image runs as a non-root user; it holds no `.org` files outside
# fixtures and no `*.db` files; no key files, private key armor, env files or
# data (task 14.2); the container serves GET /healthz with HTTP 200
# when started against a bare remote built from fixtures/edge-notes inside a
# throwaway volume (no deploy key: read-only mode), and GET /api/search (SQLite
# FTS5 from node:sqlite) answers 200 with result groups, and GET / returns the PWA page
# (no-cache) whose main script is served as immutable. Prints the image size.
# The PWA's main chunk names the build (pocket-real-version): it holds the root
# package.json version and, when COMMIT_SHA is set, that SHA's first 7 characters.
# With SMOKE_SSH=1 it also connects to github.com with the image's ssh and
# pinned known_hosts (no key): the host key must be accepted, so the only
# failure allowed is "Permission denied (publickey)".
set -euo pipefail
image="${1:?usage: docker-smoke.sh <image>}"
root="$(cd "$(dirname "$0")/.." && pwd -P)"
fixtures="${FIXTURES_DIR:-$root/fixtures/edge-notes}"
name="orp-smoke-$$"
vol="orp-smoke-$$"
port="${SMOKE_PORT:-18080}"

cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker volume rm -f "$vol" >/dev/null 2>&1 || true
}
trap cleanup EXIT

bytes="$(docker image inspect "$image" --format '{{.Size}}')"
awk -v b="$bytes" 'BEGIN { printf "image size: %.1f MB (%d bytes)\n", b / 1000000, b }'

uid="$(docker run --rm --entrypoint id "$image" -u)"
user="$(docker run --rm --entrypoint id "$image" -un)"
echo "image user: $user (id -u: $uid)"
if [ "$uid" = "0" ]; then
  echo "smoke: FAIL the image runs as root" >&2
  exit 1
fi

# Every *.db file anywhere, and every *.org file not under a fixtures directory.
# The scan runs as root, so a non-zero exit is a real failure, not noise.
scan_status=0
listing="$(docker run --rm --user 0 --entrypoint sh "$image" -c \
  "find / \\( -path /proc -o -path /sys -o -path /dev \\) -prune -o -type f \\( -name '*.org' -o -name '*.db' \\) -print 2>/dev/null")" \
  || scan_status=$?
if [ "$scan_status" -ne 0 ]; then
  echo "smoke: FAIL the image file scan exited with status $scan_status" >&2
  exit 1
fi
found="$(printf '%s\n' "$listing" | awk '/\.db$/ || (/\.org$/ && !/\/fixtures\//)')"
if [ -n "$found" ]; then
  echo "smoke: FAIL the image contains a .db file, or an .org file outside fixtures:" >&2
  echo "$found" | sed 's/^/  /' >&2
  exit 1
fi
echo "image listing: no .org files outside fixtures, no .db files"

# The PWA ships the app page only (batch 13): no component story page or its chunk.
stories="$(docker run --rm --entrypoint sh "$image" -c "ls /app/public /app/public/assets" | grep -i 'stor' || true)"
if [ -n "$stories" ]; then
  echo "smoke: FAIL the image ships the component story page:" >&2
  echo "$stories" | sed 's/^/  /' >&2
  exit 1
fi
echo "image listing: no component story page in /app/public"

# The build's identity (pocket-real-version): Settings > About reads it from the main chunk.
version="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$root/package.json" | head -n 1)"
[ -n "$version" ] || { echo "smoke: FAIL could not read the version from package.json" >&2; exit 1; }
sha7=""
if [ -n "${COMMIT_SHA:-}" ]; then
  if ! [[ "$COMMIT_SHA" =~ ^[0-9a-fA-F]{7,40}$ ]]; then
    echo "smoke: FAIL COMMIT_SHA is not 7 to 40 hex characters: $COMMIT_SHA" >&2
    exit 1
  fi
  sha7="$(printf '%s' "$COMMIT_SHA" | cut -c1-7 | tr 'A-F' 'a-f')"
fi
# Both values are passed as arguments, never spliced into the container's script.
stamp_status=0
stamp="$(docker run --rm --entrypoint sh "$image" -c '
  set -e
  main="$(ls /app/public/assets/main-*.js | head -n 1)"
  grep -qF -e "$1" "$main" || { echo "$main lacks the version $1"; exit 0; }
  [ -z "$2" ] || grep -qF -e "$2" "$main" || { echo "$main lacks the commit $2"; exit 0; }
  true' sh "$version" "$sha7")" || stamp_status=$?
if [ "$stamp_status" -ne 0 ] || [ -n "$stamp" ]; then
  echo "smoke: FAIL the PWA does not name its build: ${stamp:-exit status $stamp_status}" >&2
  exit 1
fi
echo "pwa: the main chunk names version $version${sha7:+ and commit $sha7}"

# No keys or env files (task 14.2, spec "Image contains no notes"): no file named like
# key material or an env file anywhere, no private key armor in the app, home, ssh or
# secret directories (system libraries like libcrypto carry the armor as strings, so
# they are not searched), /data empty and nothing under /run/secrets.
key_status=0
keys="$(docker run --rm --user 0 --entrypoint sh "$image" -c '
  find / \( -path /proc -o -path /sys -o -path /dev -o -path /etc/ssl \
    -o -path /usr/share/ca-certificates \) -prune -o -type f \( \
    -name "*deploy_key*" -o -name "id_rsa*" -o -name "id_ed25519*" -o -name "id_ecdsa*" \
    -o -name "id_dsa*" -o -name "*.pem" -o -name "*.key" -o -name "*.p12" -o -name ".env" \
    -o -name ".env.*" -o -name ".orgids" \) -print 2>/dev/null
  for d in /app /data /home /root /etc/ssh /run; do
    [ -d "$d" ] && grep -rlE "PRIVATE KEY( BLOCK)?-----" "$d" 2>/dev/null
  done
  [ -z "$(ls -A /data)" ] || echo "/data is not empty"
  [ ! -d /run/secrets ] || [ -z "$(ls -A /run/secrets)" ] || echo "/run/secrets is not empty"
  true')" || key_status=$?
if [ "$key_status" -ne 0 ]; then
  echo "smoke: FAIL the image key scan exited with status $key_status" >&2
  exit 1
fi
if [ -n "$keys" ]; then
  echo "smoke: FAIL the image contains key material, an env file or data:" >&2
  echo "$keys" | sed 's/^/  /' >&2
  exit 1
fi
echo "image listing: no key files, no private key armor, no env files, /data empty"

if [ "${SMOKE_SSH:-0}" = "1" ]; then
  out="$(docker run --rm --entrypoint ssh "$image" -T -o BatchMode=yes -o IdentitiesOnly=yes \
    -o IdentityFile=/dev/null -o StrictHostKeyChecking=yes -o GlobalKnownHostsFile=/dev/null \
    -o UserKnownHostsFile=/etc/ssh/ssh_known_hosts -o ConnectTimeout=15 git@github.com 2>&1 || true)"
  case "$out" in
    *'Permission denied (publickey)'*) echo "ssh: github.com host key matches the pinned known_hosts" ;;
    *) echo "smoke: FAIL ssh to github.com did not reach key authentication:" >&2
       echo "$out" | sed 's/^/  /' >&2
       exit 1 ;;
  esac
fi

# A bare remote with the fixture notes, created inside the volume by the image's own user.
docker volume create "$vol" >/dev/null
docker run --rm -v "$vol:/data" -v "$fixtures:/fixtures:ro" --entrypoint sh "$image" -c '
  set -e
  export GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_NAME=smoke GIT_AUTHOR_EMAIL=smoke@example.com \
         GIT_COMMITTER_NAME=smoke GIT_COMMITTER_EMAIL=smoke@example.com
  git init -q --bare -b main /data/remote.git
  git init -q -b main /tmp/seed
  cp -R /fixtures/. /tmp/seed/
  cd /tmp/seed
  git add -A
  git commit -q -m "#desktop: seed from fixtures/edge-notes"
  git push -q /data/remote.git main
'

docker run -d --name "$name" -v "$vol:/data" -p "127.0.0.1:$port:8080" \
  -e NOTES_REMOTE=/data/remote.git -e NOTES_BRANCH=main \
  -e GIT_AUTHOR_NAME=org-roam-pocket -e GIT_AUTHOR_EMAIL=pocket@example.com \
  -e TZ=UTC "$image" >/dev/null

for _ in $(seq 1 60); do
  if body="$(curl -fsS "http://127.0.0.1:$port/healthz" 2>/dev/null)"; then
    case "$body" in
      *'"ok":true'*)
        echo "healthz: $body"
        nodes="$(curl -fsS "http://127.0.0.1:$port/api/index" | grep -o '"id":' | wc -l | tr -d ' ')"
        echo "api/index: $nodes nodes"
        [ "$nodes" -gt 0 ] || { echo "smoke: FAIL empty index" >&2; docker logs "$name" >&2; exit 1; }
        # Full text (FTS5 in the image's Node build): "idea" is in fixtures/edge-notes.
        search="$(curl -fsS "http://127.0.0.1:$port/api/search?q=idea")" \
          || { echo "smoke: FAIL /api/search did not return 200" >&2; docker logs "$name" >&2; exit 1; }
        case "$search" in
          *'"groups":[{'*) echo "api/search: $(printf '%s' "$search" | grep -o '"total":[0-9]*' | tr -d '"total:') notes match q=idea" ;;
          *) echo "smoke: FAIL /api/search returned no groups: $search" >&2; exit 1 ;;
        esac
        # The PWA on the same port (batch 14 follow-up): / is the app page, not cached;
        # the script it loads is a hashed asset cached as immutable.
        # -i: headers and body in one capture (no temp file).
        page="$(curl -fsS -i "http://127.0.0.1:$port/")" \
          || { echo "smoke: FAIL GET / did not return 200" >&2; docker logs "$name" >&2; exit 1; }
        case "$page" in
          *'<div id="root"></div>'*) ;;
          *) echo "smoke: FAIL GET / is not the PWA page" >&2; exit 1 ;;
        esac
        printf '%s' "$page" | grep -qi '^cache-control: no-cache' \
          || { echo "smoke: FAIL GET / is not no-cache" >&2; exit 1; }
        asset="$(printf '%s' "$page" | grep -o '/assets/main-[A-Za-z0-9_-]*\.js' | head -n 1)"
        [ -n "$asset" ] || { echo "smoke: FAIL the page names no main script" >&2; exit 1; }
        curl -fsS -I "http://127.0.0.1:$port$asset" | grep -qi '^cache-control:.*immutable' \
          || { echo "smoke: FAIL $asset is not served as immutable" >&2; exit 1; }
        echo "pwa: / serves the app page; $asset is immutable"
        # The service worker (batch 11): served from the image, never cached by HTTP.
        curl -fsS -i "http://127.0.0.1:$port/sw.js" | grep -qi '^cache-control: no-cache' \
          || { echo "smoke: FAIL GET /sw.js is missing or cacheable" >&2; exit 1; }
        echo "pwa: /sw.js is served, no-cache"
        docker logs "$name" 2>&1 | grep -q 'ready on port 8080' \
          || { echo "smoke: FAIL no ready line in the logs" >&2; docker logs "$name" >&2; exit 1; }
        echo "smoke: /healthz ok"
        exit 0
        ;;
    esac
  fi
  sleep 1
done
echo "smoke: FAIL /healthz did not return ok within 60 s" >&2
docker logs "$name" >&2 || true
exit 1
