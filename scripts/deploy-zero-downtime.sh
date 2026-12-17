#!/usr/bin/env bash
# Blue/green deploy on the server, run by the workflow from the deploy folder.
#
# Two app containers (<APP_NAME>-blue / -green) sit behind an nginx proxy container
# (<APP_NAME>-proxy) published on 127.0.0.1:<APP_PORT>. The new image starts as the idle colour,
# must pass /api/health, then the proxy reloads to it and the old colour is removed. A failed
# candidate is removed and the live colour keeps serving.
set -euo pipefail

APP_NAME="${APP_NAME:?APP_NAME is required (e.g. lenden)}"
PUBLIC_PORT="${APP_PORT:?APP_PORT is required}"
CONTAINER_PORT="${CONTAINER_PORT:-$PUBLIC_PORT}"
IMAGE_TAG="${IMAGE_TAG:?IMAGE_TAG is required (e.g. ghcr.io/owner/repo:sha)}"
PREVIOUS_TAG="${PREVIOUS_TAG:-${APP_NAME}:previous}"
NETWORK="${NETWORK:-${APP_NAME}-net}"
PROXY_NAME="${PROXY_NAME:-${APP_NAME}-proxy}"
BLUE_NAME="${APP_NAME}-blue"
GREEN_NAME="${APP_NAME}-green"
# Bind the proxy to loopback only; the host's nginx is the only way in.
BIND_ADDRESS="${BIND_ADDRESS:-127.0.0.1}"
HEALTH_PATH="/api/health"
HEALTH_ATTEMPTS="${HEALTH_ATTEMPTS:-36}"
HEALTH_SLEEP_SEC="${HEALTH_SLEEP_SEC:-5}"
DRAIN_SEC="${DRAIN_SEC:-5}"
DEPLOY_DIR="${DEPLOY_DIR:-$(pwd)}"
RUNTIME_DIR="${RUNTIME_DIR:-$(dirname "$DEPLOY_DIR")/${APP_NAME}-runtime}"
STATE_FILE="${RUNTIME_DIR}/.deploy-active"
NGINX_SRC="${DEPLOY_DIR}/deploy/nginx"
NGINX_DIR="${RUNTIME_DIR}/nginx"

for value in "$PUBLIC_PORT" "$CONTAINER_PORT"; do
  case "$value" in
    ''|*[!0-9]*)
      echo "APP_PORT and CONTAINER_PORT must be numbers (got: '${value}')" >&2
      exit 1
      ;;
  esac
done

cd "$DEPLOY_DIR"
mkdir -p "$RUNTIME_DIR" "$NGINX_DIR"

if [ ! -f .env ]; then
  echo "Missing .env in ${DEPLOY_DIR}" >&2
  exit 1
fi
if [ ! -f "${NGINX_SRC}/nginx.conf" ]; then
  echo "Missing ${NGINX_SRC}/nginx.conf" >&2
  exit 1
fi
cp "${NGINX_SRC}/nginx.conf" "${NGINX_DIR}/nginx.conf"

other_color() {
  if [ "$1" = "blue" ]; then echo green; else echo blue; fi
}

color_name() {
  if [ "$1" = "blue" ]; then echo "$BLUE_NAME"; else echo "$GREEN_NAME"; fi
}

is_running() {
  docker ps --format '{{.Names}}' | grep -qx "$1"
}

write_upstream() {
  cat > "${NGINX_DIR}/upstream.conf" <<CONF
upstream app_upstream {
  server $(color_name "$1"):${CONTAINER_PORT};
  keepalive 16;
}
CONF
}

wait_healthy_container() {
  local name="$1" i
  echo "Waiting for ${name} to be healthy..."
  for i in $(seq 1 "$HEALTH_ATTEMPTS"); do
    if ! is_running "$name"; then
      echo "Container ${name} exited early"
      docker logs "$name" || true
      return 1
    fi
    if docker exec "$name" curl -fsS "http://127.0.0.1:${CONTAINER_PORT}${HEALTH_PATH}" >/dev/null 2>&1; then
      echo "Health check passed (attempt ${i})"
      return 0
    fi
    echo "Attempt ${i}/${HEALTH_ATTEMPTS}: not ready yet"
    sleep "$HEALTH_SLEEP_SEC"
  done
  docker logs "$name" || true
  return 1
}

wait_healthy_public() {
  local i
  echo "Waiting for ${BIND_ADDRESS}:${PUBLIC_PORT} to be healthy..."
  for i in $(seq 1 "$HEALTH_ATTEMPTS"); do
    if curl -fsS "http://${BIND_ADDRESS}:${PUBLIC_PORT}${HEALTH_PATH}" >/dev/null 2>&1; then
      echo "Public health check passed (attempt ${i})"
      return 0
    fi
    echo "Attempt ${i}/${HEALTH_ATTEMPTS}: proxy not ready yet"
    sleep "$HEALTH_SLEEP_SEC"
  done
  return 1
}

ensure_network() {
  if ! docker network inspect "$NETWORK" >/dev/null 2>&1; then
    echo "Creating network ${NETWORK}..."
    docker network create "$NETWORK"
  fi
}

start_proxy() {
  write_upstream "$1"
  docker rm -f "$PROXY_NAME" >/dev/null 2>&1 || true
  echo "Starting proxy on ${BIND_ADDRESS}:${PUBLIC_PORT}..."
  docker run -d \
    --restart always \
    --name "$PROXY_NAME" \
    --network "$NETWORK" \
    -p "${BIND_ADDRESS}:${PUBLIC_PORT}:80" \
    -v "${NGINX_DIR}/nginx.conf:/etc/nginx/nginx.conf:ro" \
    -v "${NGINX_DIR}/upstream.conf:/etc/nginx/conf.d/upstream.conf:ro" \
    nginx:alpine
}

# Point the proxy at a colour: reload it in place, or start it when it isn't running.
switch_proxy() {
  write_upstream "$1"
  if ! is_running "$PROXY_NAME"; then
    start_proxy "$1"
    return 0
  fi
  docker exec "$PROXY_NAME" nginx -t
  docker exec "$PROXY_NAME" nginx -s reload
}

# host.docker.internal reaches services on this server (e.g. PostgreSQL) from the container.
run_app() {
  docker run -d \
    --init \
    --add-host host.docker.internal:host-gateway \
    --restart always \
    --name "$1" \
    --network "$NETWORK" \
    -e PORT="$CONTAINER_PORT" \
    -v "${DEPLOY_DIR}/.env:/app/.env:ro" \
    "$IMAGE_TAG"
}

prune_old_images() {
  local repo="${IMAGE_TAG%:*}"
  docker images --format '{{.Repository}}:{{.Tag}}' \
    | grep -F "${repo}:" \
    | grep -Fxv "$IMAGE_TAG" \
    | xargs -r docker rmi >/dev/null 2>&1 || true
  docker image prune -f >/dev/null 2>&1 || true
}

active="blue"
if [ -f "$STATE_FILE" ]; then
  active="$(tr -d '[:space:]' < "$STATE_FILE")"
fi
if [ "$active" != "blue" ] && [ "$active" != "green" ]; then
  active="blue"
fi
candidate="$(other_color "$active")"
active_name="$(color_name "$active")"
candidate_name="$(color_name "$candidate")"

echo "Runtime ${RUNTIME_DIR}"
echo "Active=${active} (${active_name})  Candidate=${candidate} (${candidate_name})"
echo "Public ${BIND_ADDRESS}:${PUBLIC_PORT}  Container port ${CONTAINER_PORT}"

cleanup_on_error() {
  local exit_code=$?
  if [ "$exit_code" -ne 0 ]; then
    echo "Deploy failed (exit ${exit_code}); removing candidate ${candidate_name}"
    docker rm -f "$candidate_name" >/dev/null 2>&1 || true
    # The upstream file may already name the candidate: point it back, so the proxy still starts after a restart.
    if is_running "$active_name"; then write_upstream "$active" || true; fi
  fi
}
trap cleanup_on_error EXIT

ensure_network

# Keep the image that is live now, for a manual rollback.
if docker inspect "$active_name" >/dev/null 2>&1; then
  docker tag "$(docker inspect --format='{{.Image}}' "$active_name")" "$PREVIOUS_TAG" || true
fi

echo "Pulling image ${IMAGE_TAG}..."
docker pull "$IMAGE_TAG"

echo "Starting candidate ${candidate_name}..."
docker rm -f "$candidate_name" >/dev/null 2>&1 || true
run_app "$candidate_name"

if ! wait_healthy_container "$candidate_name"; then
  echo "Candidate failed; the live colour keeps serving"
  exit 1
fi

# First deploy (or the live colour is gone): send the proxy straight to the candidate.
if ! is_running "$active_name"; then
  echo "No live backend; pointing the proxy at ${candidate}..."
  switch_proxy "$candidate"
  if ! wait_healthy_public; then
    echo "Proxy health check failed"
    exit 1
  fi
  echo "$candidate" > "$STATE_FILE"
  prune_old_images
  echo "Deploy done. Live colour=${candidate} on ${BIND_ADDRESS}:${PUBLIC_PORT}"
  exit 0
fi

echo "Switching the proxy to ${candidate}..."
switch_proxy "$candidate"

if ! wait_healthy_public; then
  echo "Proxy health check failed after the switch; going back to ${active}"
  switch_proxy "$active"
  exit 1
fi

echo "Draining ${active_name} for ${DRAIN_SEC}s..."
sleep "$DRAIN_SEC"
# A normal stop (SIGTERM, then up to 30s) lets in-flight requests and the emails/webhooks they
# started finish; only then is the container removed.
docker stop --time 30 "$active_name" >/dev/null 2>&1 || true
docker rm "$active_name" >/dev/null 2>&1 || true

echo "$candidate" > "$STATE_FILE"
prune_old_images
echo "Deploy done. Live colour=${candidate} on ${BIND_ADDRESS}:${PUBLIC_PORT}"
