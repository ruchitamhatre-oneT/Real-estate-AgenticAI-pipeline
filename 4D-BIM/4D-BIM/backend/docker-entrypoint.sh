#!/bin/sh
set -e

case "$1" in
  api)
    echo "[entrypoint] running database migrations"
    alembic upgrade head
    python -m app.cli seed-admin
    if [ "$SEED_ON_START" = "true" ]; then
      python -m app.cli seed-folder
    fi
    if [ "$RELOAD" = "true" ]; then
      exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload --reload-dir app --no-access-log
    fi
    exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers "${WEB_CONCURRENCY:-2}" \
      --proxy-headers --forwarded-allow-ips "*" --no-access-log
    ;;
  worker)
    exec python -m app.worker.local_runner
    ;;
  ecs-worker)
    exec python -m app.worker.ecs_runner
    ;;
  *)
    exec "$@"
    ;;
esac
