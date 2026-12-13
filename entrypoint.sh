#!/bin/sh
set -e

export PATH="/app/node_modules/.bin:$PATH"

# Settings come from the .env file the deploy mounts at /app/.env. PORT from `docker run -e`
# wins over the file so the container always listens where the proxy expects it.
if [ ! -f /app/.env ]; then
  echo "Missing /app/.env (the deploy mounts it)" >&2
  exit 1
fi

_PORT="$PORT"
set -a
# shellcheck disable=SC1091
. /app/.env
set +a
[ -n "$_PORT" ] && PORT="$_PORT"
export PORT
unset _PORT

case "$PORT" in
  ''|*[!0-9]*)
    echo "PORT must be a number (got: '${PORT}')" >&2
    exit 1
    ;;
esac

for var in DATABASE_URL SESSION_SECRET SITE_URL CRON_SECRET; do
  eval "value=\$$var"
  if [ -z "$value" ]; then
    echo "Missing required environment variable: $var" >&2
    exit 1
  fi
done

if [ "${RUN_DB_MIGRATIONS}" = "true" ]; then
  echo "Running database migrations..."
  prisma migrate deploy
fi

if [ "${RUN_DB_SEED}" = "true" ]; then
  echo "Seeding database..."
  prisma db seed
fi

# Background jobs: call /api/cron/run every CRON_INTERVAL_SECONDS (0 turns it off). During a
# blue/green switch both containers may call it for a moment, which the route allows.
CRON_INTERVAL_SECONDS="${CRON_INTERVAL_SECONDS:-300}"
case "$CRON_INTERVAL_SECONDS" in
  ''|*[!0-9]*)
    echo "CRON_INTERVAL_SECONDS must be a number (got: '${CRON_INTERVAL_SECONDS}')" >&2
    exit 1
    ;;
esac
if [ "$CRON_INTERVAL_SECONDS" -gt 0 ]; then
  (
    sleep 30
    while true; do
      curl -fsS -o /dev/null -H "Authorization: Bearer ${CRON_SECRET}" "http://127.0.0.1:${PORT}/api/cron/run" \
        || echo "Cron run failed" >&2
      sleep "$CRON_INTERVAL_SECONDS"
    done
  ) &
fi

echo "Starting Lenden on PORT=${PORT}..."
exec react-router-serve ./build/server/index.js
