#!/bin/bash
# Makes a draft GitHub release from a finished build. Needs TAG, VERSION, GH_TOKEN and GITHUB_REPOSITORY.
set -euo pipefail
bundle=$1
out=$(mktemp -d)

# GitHub replaces the spaces in file names, so the files get names without any.
cp "$bundle"/dmg/*.dmg "$out/Added-Time-Desktop.dmg"
cp "$bundle"/macos/*.app.tar.gz "$out/Added-Time-Desktop.app.tar.gz"

# The app reads this file to find out about a new version.
jq -n \
  --arg version "$VERSION" \
  --arg date "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --rawfile notes release-notes.md \
  --rawfile signature "$(ls "$bundle"/macos/*.app.tar.gz.sig)" \
  --arg url "https://github.com/$GITHUB_REPOSITORY/releases/download/$TAG/Added-Time-Desktop.app.tar.gz" \
  '{signature: $signature, url: $url} as $mac
   | {version: $version, pub_date: $date, notes: ($notes | rtrimstr("\n")),
      platforms: {"darwin-aarch64": $mac, "darwin-x86_64": $mac}}' > "$out/latest.json"

gh release create "$TAG" --repo "$GITHUB_REPOSITORY" --verify-tag --draft \
  --title "Added Time Desktop $VERSION" --notes-file release-notes.md "$out"/*
