#!/usr/bin/env bash
# Builds the app and publishes it to serotonin.ai/weights/ by copying the build
# into the GitHub Pages repo, the same way bothub (bots/) and portfolio (root) do.
set -euo pipefail

cd "$(dirname "$0")"
PAGES=../mlohbihler.github.io
TARGET=$PAGES/weights

npm run lint
npm test
npm run build

rm -rf "$TARGET"
mkdir -p "$TARGET"
cp -R dist/* "$TARGET/"

cd "$PAGES"
git add weights
git commit -m 'script deployment'
git push
