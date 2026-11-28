#!/bin/sh
# Restore a backup.
#   restore.sh <stamp|latest> [target_db] [source_db]
# Restore drill (safe, never touches live data):
#   docker compose exec backup restore.sh latest hometech_restore_test
# This restores into a scratch database, prints row counts next to the live DB, then drops the scratch DB.
# Restoring over the live DB (target = hometech) requires CONFIRM=yes and stopping app + n8n first.
# Pull from Spaces first if the local copy is gone:
#   rclone copy spaces:$SPACES_BUCKET/hometech/<stamp> /backups/<stamp>
set -eu
stamp="${1:?usage: restore.sh <stamp|latest> [target_db] [source_db]}"
target="${2:-hometech_restore_test}"
source_db="${3:-hometech}"

if [ "$stamp" = "latest" ]; then
  stamp=$(ls -1 /backups | sort | tail -n 1)
fi
dir="/backups/${stamp}"
[ -f "${dir}/${source_db}.dump" ] || { echo "no ${source_db}.dump in ${dir}"; exit 1; }
( cd "$dir" && sha256sum -c SHA256SUMS )

if [ "$target" = "$source_db" ] && [ "${CONFIRM:-}" != "yes" ]; then
  echo "Refusing to overwrite live database '${target}'. Re-run with CONFIRM=yes after stopping app and n8n."
  exit 1
fi

scratch=0
if [ "$target" != "$source_db" ]; then
  scratch=1
  psql -v ON_ERROR_STOP=1 -d postgres -c "DROP DATABASE IF EXISTS ${target};" -c "CREATE DATABASE ${target};"
  psql -v ON_ERROR_STOP=1 -d "$target" -c "CREATE EXTENSION IF NOT EXISTS vector;"
fi

pg_restore --no-owner --clean --if-exists --exit-on-error -d "$target" "${dir}/${source_db}.dump" \
  || pg_restore --no-owner -d "$target" "${dir}/${source_db}.dump"

if [ "$source_db" = "hometech" ]; then
  q="select 'orders', count(*) from orders union all select 'tickets', count(*) from tickets union all select 'kb_documents', count(*) from kb_documents union all select 'staff', count(*) from staff;"
  echo "== restored (${target})"; psql -At -d "$target" -c "$q"
  echo "== live (hometech)";      psql -At -d hometech -c "$q"
fi

if [ "$scratch" = 1 ] && [ "${KEEP:-}" != "yes" ]; then
  psql -d postgres -c "DROP DATABASE ${target};" >/dev/null
  echo "[restore] drill OK – scratch database ${target} dropped (KEEP=yes to keep it)"
fi
