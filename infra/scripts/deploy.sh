#!/usr/bin/env bash
# Обновление на сервере: git pull → сборка образов → миграции → перезапуск без простоя БД
set -euo pipefail
cd /opt/hwp/app
git fetch --all && git checkout "${1:-main}" && git pull --ff-only
cd infra/prod
export APP_VERSION=$(git rev-parse --short HEAD)
docker compose -f docker-compose.prod.yml --env-file /opt/hwp/config/compose.env build migrate web
docker compose -f docker-compose.prod.yml --env-file /opt/hwp/config/compose.env up -d
docker image prune -f
curl -fs https://api.$(grep -m1 server_name nginx/conf.d/hwp.conf | awk '{print $2}' | sed 's/^api\.//;s/;//')/api/v1/health && echo "DEPLOY OK"
