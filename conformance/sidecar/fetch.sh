#!/bin/sh
# fetch.sh DEST PINS_FILE   shallow-fetch the exact commits listed in PINS_FILE
# (lines "<owner/repo> <sha>", '#' comments). Runs inside the oracle image build.
set -eu
dest=${1:?dest required}
pins=${2:?pins file required}
mkdir -p "$dest"
grep -v '^[[:space:]]*\(#\|$\)' "$pins" | while read -r repo sha; do
  name=$(basename "$repo" .el)
  git init -q "$dest/$name"
  git -C "$dest/$name" fetch -q --depth 1 "https://github.com/$repo" "$sha"
  git -C "$dest/$name" checkout -q FETCH_HEAD
  got=$(git -C "$dest/$name" rev-parse HEAD)
  [ "$got" = "$sha" ] || { echo "fetch.sh: $repo is $got, expected $sha" >&2; exit 1; }
  echo "$repo $got" >> "$dest/PINS"
  # drop VCS metadata and test suites (org-roam tests need buttercup)
  find "${dest:?}/${name:?}" -maxdepth 1 \( -name .git -o -name tests -o -name test -o -name testing \) \
    -exec rm -r {} +
done
cat "$dest/PINS"
