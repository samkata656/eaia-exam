#!/bin/sh
# Runs backup.sh once a day at BACKUP_TIME (HH:MM, container TZ). No cron daemon, no root needed.
set -eu
BACKUP_TIME="${BACKUP_TIME:-03:15}"
echo "[scheduler] daily backup at ${BACKUP_TIME} (${TZ:-UTC})"
while true; do
  now=$(date +%s)
  next=$(date -d "$(date +%Y-%m-%d) ${BACKUP_TIME}" +%s)
  [ "$next" -le "$now" ] && next=$((next + 86400))
  sleep $((next - now))
  backup.sh || echo "[scheduler] backup FAILED (exit $?)"
done
