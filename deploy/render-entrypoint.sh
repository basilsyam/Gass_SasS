#!/bin/sh
set -eu

if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL is required." >&2
  exit 1
fi

if [ -z "${GAS_SYNC_SECRET:-}" ]; then
  echo "ERROR: GAS_SYNC_SECRET is required (64 hex chars)." >&2
  exit 1
fi

if [ -z "${APP_ORIGIN:-}" ] && [ -n "${RENDER_EXTERNAL_URL:-}" ]; then
  export APP_ORIGIN="${RENDER_EXTERNAL_URL%/}"
fi

if [ -z "${APP_ORIGIN:-}" ]; then
  echo "ERROR: APP_ORIGIN is required (e.g. https://your-app.onrender.com)." >&2
  exit 1
fi

export NODE_ENV="${NODE_ENV:-production}"
export TRUST_LOOPBACK_PROXY="${TRUST_LOOPBACK_PROXY:-1}"
export CADDY_PORT="${PORT:-10000}"
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=320}"

echo "Running database migrations..."
npm --prefix /app/backend run db:migrate

if [ -n "${OWNER_EMAIL:-}" ] && [ -n "${OWNER_PASSWORD:-}" ]; then
  OWNER_COUNT="$(cd /app/backend && node --input-type=module -e 'import { Database } from "./dist/backend/src/database.js"; const db = new Database(); try { console.log(await db.owner.count()); } finally { await db.$disconnect(); }')"
  if [ "$OWNER_COUNT" = "0" ]; then
    echo "Creating initial platform owner..."
    npm --prefix /app/backend run owner:create
    echo "Platform owner created. Remember to remove OWNER_EMAIL and OWNER_PASSWORD from Render environment variables."
  else
    echo "Platform owner already exists; skipping owner:create. You can remove OWNER_EMAIL and OWNER_PASSWORD from Render environment variables."
  fi
fi

echo "Validating Caddy configuration..."
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile

echo "Starting NestJS backend on 127.0.0.1:4310..."
PORT=4310 BIND_ADDRESS=127.0.0.1 node /app/backend/dist/backend/src/main.js &
NODE_PID=$!

i=0
until node -e 'fetch("http://127.0.0.1:4310/api/v1/health").then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))'; do
  if ! kill -0 "$NODE_PID" 2>/dev/null; then
    echo "Backend process exited unexpectedly." >&2
    wait "$NODE_PID" || true
    exit 1
  fi
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then
    echo "Backend health check timed out." >&2
    kill -TERM "$NODE_PID" 2>/dev/null || true
    exit 1
  fi
  sleep 0.5
done

echo "Starting Caddy on port ${CADDY_PORT} for ${APP_ORIGIN}..."
caddy run --config /etc/caddy/Caddyfile --adapter caddyfile &
CADDY_PID=$!

cleanup() {
  kill -TERM "$NODE_PID" "$CADDY_PID" 2>/dev/null || true
  wait "$NODE_PID" 2>/dev/null || true
  wait "$CADDY_PID" 2>/dev/null || true
}
trap 'cleanup; exit 0' TERM INT

while kill -0 "$NODE_PID" 2>/dev/null && kill -0 "$CADDY_PID" 2>/dev/null; do
  sleep 2 &
  wait $!
done

echo "A supervised process exited unexpectedly; shutting down." >&2
cleanup
exit 1
