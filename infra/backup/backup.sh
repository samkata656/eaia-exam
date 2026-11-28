#!/bin/sh
# One backup run: dumps `hometech` and `n8n`, rotates local copies, mirrors to Spaces.
# Manual run: docker compose exec backup backup.sh
set -eu
: "${PGHOST:?}" "${PGUSER:?}" "${PGPASSWORD:?}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
REMOTE_RETENTION_DAYS="${REMOTE_RETENTION_DAYS:-30}"
stamp=$(date +%Y%m%d-%H%M%S)
dir="/backups/${stamp}"
mkdir -p "$dir"

for db in hometech n8n; do
  pg_dump --format=custom --no-owner --file="${dir}/${db}.dump" "$db"
  echo "[backup] ${db}: $(du -h "${dir}/${db}.dump" | cut -f1)"
done
( cd "$dir" && sha256sum ./*.dump > SHA256SUMS )

# local rotation: drop backup folders older than RETENTION_DAYS
find /backups -mindepth 1 -maxdepth 1 -type d -mtime "+${RETENTION_DAYS}" -exec rm -r {} +

if [ -n "${SPACES_BUCKET:-}" ]; then
  rclone copy "$dir" "spaces:${SPACES_BUCKET}/hometech/${stamp}" --s3-no-check-bucket
  rclone delete "spaces:${SPACES_BUCKET}/hometech" --min-age "${REMOTE_RETENTION_DAYS}d" --s3-no-check-bucket || true
  echo "[backup] uploaded to spaces:${SPACES_BUCKET}/hometech/${stamp}"
else
  echo "[backup] SPACES_BUCKET empty – local copy only"
fi
echo "[backup] done: ${dir}"
