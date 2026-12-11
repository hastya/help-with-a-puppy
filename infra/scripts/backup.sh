#!/usr/bin/env bash
# ---------------------------------------------------------------------
#  Ежедневный бэкап Help with a pet (cron: 30 3 * * * /opt/hwp/app/infra/scripts/backup.sh)
#   - логический дамп PostgreSQL (pg_dump -Fc) + файлы uploads
#   - хранение: 14 дневных локально; копия в S3-совместимое хранилище (Yandex Object Storage / VK Cloud / Selectel)
#   - WAL-архив (/opt/hwp/backups/wal) позволяет восстановление на момент времени (PITR)
#  Требуется: docker, (опционально) rclone с настроенным remote "s3backup"
# ---------------------------------------------------------------------
set -euo pipefail
TS=$(date +%Y%m%d_%H%M)
DIR=/opt/hwp/backups
mkdir -p "$DIR/daily" "$DIR/wal"
cd /opt/hwp/app/infra/prod

docker compose -f docker-compose.prod.yml --env-file /opt/hwp/config/compose.env exec -T postgres \
  pg_dump -U hwp -Fc hwp > "$DIR/daily/hwp_$TS.dump"
tar -czf "$DIR/daily/uploads_$TS.tar.gz" -C /opt/hwp/data uploads

# Проверка целостности дампа
docker run --rm -v "$DIR/daily:/d" postgres:16-alpine pg_restore -l "/d/hwp_$TS.dump" > /dev/null

find "$DIR/daily" -type f -mtime +14 -delete
find "$DIR/wal" -type f -mtime +7 -delete

if command -v rclone >/dev/null && rclone listremotes | grep -q '^s3backup:'; then
  rclone copy "$DIR/daily" s3backup:hwp-backups/daily --max-age 25h
fi
echo "[$(date)] backup OK: hwp_$TS.dump"
