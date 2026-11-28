#!/usr/bin/env bash
# Builds the app and publishes it to serotonin.ai/weights/ by copying the build
# into the GitHub Pages repo, the same way bothub (bots/) and portfolio (root) do.
set -euo pipefail

cd "$(dirname "$0")"
PAGES=../mlohbihler.github.io
TARGET=$PAGES/weights

# Only publish what is committed, so the live site always matches a commit in git.
if [ -n "$(git status --porcelain)" ]; then
  echo "deploy: uncommitted changes in $(pwd); commit or stash them first." >&2
  exit 1
fi

# The Pages repo must be a clean, up-to-date checkout: the deploy commit should hold
# only weights/, and the push must not be rejected for being behind (e.g. after a
# portfolio deploy from another machine).
if ! git -C "$PAGES" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "deploy: $PAGES is not a git checkout of mlohbihler.github.io." >&2
  exit 1
fi
if [ -n "$(git -C "$PAGES" status --porcelain)" ]; then
  echo "deploy: $PAGES has uncommitted changes; clean it up first." >&2
  exit 1
fi
git -C "$PAGES" pull --ff-only

npm run lint
npm test
npm run build

rm -rf "$TARGET"
mkdir -p "$TARGET"
cp -R dist/* "$TARGET/"

cd "$PAGES"
git add weights
git commit -m "script deployment (weights $(git -C "$OLDPWD" rev-parse --short HEAD))" -- weights
git push
