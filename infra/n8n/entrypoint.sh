#!/bin/sh
# Bootstraps n8n on every start:
#   1. writes credentials (from HT_* env vars) + templated workflows into a private temp dir
#   2. imports them with the n8n CLI, then publishes every workflow whose JSON has "active": true
#   3. removes the temp files and starts n8n
# The repo's n8n/workflows/*.json is the source of truth: edits made only in the UI are
# overwritten on the next restart – export them back into the repo instead.
set -eu

WORK="$(mktemp -d /tmp/ht-bootstrap.XXXXXX)"
chmod 700 "$WORK"
trap 'rm -rf "$WORK"' EXIT

node /opt/hometech/bootstrap.mjs "$WORK"

if [ -s "$WORK/credentials.json" ]; then
  n8n import:credentials --input="$WORK/credentials.json"
fi
if [ -s "$WORK/credentials-once.json" ]; then
  n8n import:credentials --input="$WORK/credentials-once.json"
  touch /home/node/.n8n/.ht-oauth-imported
fi
if [ -n "$(ls -A "$WORK/workflows" 2>/dev/null)" ]; then
  n8n import:workflow --separate --input="$WORK/workflows"
  if [ -s "$WORK/publish.txt" ]; then
    while IFS= read -r id; do
      [ -n "$id" ] && n8n publish:workflow --id="$id" || echo "[bootstrap] could not publish $id"
    done < "$WORK/publish.txt"
  fi
fi

rm -rf "$WORK"
trap - EXIT

exec /docker-entrypoint.sh "$@"
