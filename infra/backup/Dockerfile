# Backup sidecar: pg_dump (custom format) of both databases on a daily schedule,
# local 7-day rotation, optional off-site copy to DigitalOcean Spaces via rclone.
FROM postgres:19-alpine
RUN apk add --no-cache rclone tini \
 && addgroup -S backup && adduser -S -G backup -h /home/backup backup \
 && mkdir -p /backups && chown backup:backup /backups
COPY --chmod=755 backup.sh restore.sh scheduler.sh /usr/local/bin/
USER backup
ENTRYPOINT ["tini", "--"]
CMD ["scheduler.sh"]
