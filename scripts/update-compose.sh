#!/usr/bin/env bash
set -euo pipefail

file=${COMPOSE_FILE:-"$(dirname -- "${BASH_SOURCE[0]}")/../docker-compose.yml"}
if [[ $# == 2 && $1 == --compose-file ]]; then
  file=$2
elif (( $# )); then
  echo "Usage: [MOLING_WAIT_TIMEOUT=60] $0 [--compose-file PATH]" >&2
  exit 2
fi
if [[ ! -f $file ]]; then
  echo "Compose file not found: $file" >&2
  exit 1
fi

cd -- "$(dirname -- "$file")"
compose=(docker compose -f "$(basename -- "$file")")
echo "Pulling the Moling image."
"${compose[@]}" pull moling
echo "Applying the Moling update."
"${compose[@]}" up -d --remove-orphans --wait --wait-timeout "${MOLING_WAIT_TIMEOUT:-60}" moling
echo "Moling update completed."
