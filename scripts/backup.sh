#!/usr/bin/env bash
# Run daily from cron. Copy the output off the server and test a restore monthly.
set -euo pipefail
: "${DATABASE_URL:?}" "${FILE_DIR:?}" "${BACKUP_DIR:?}"
stamp=$(date +%F-%H%M)
mkdir -p "$BACKUP_DIR"
pg_dump --format=custom --file="$BACKUP_DIR/db-$stamp.dump" "$DATABASE_URL"
tar -czf "$BACKUP_DIR/files-$stamp.tar.gz" -C "$FILE_DIR" .
find "$BACKUP_DIR" -type f -mtime +30 -delete
