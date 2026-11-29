#!/usr/bin/env bash
# Fleet verbs used by the AdminPanel deploy agent: ./app.sh {start|restart|stop|logs|backup} [prod]
set -euo pipefail
cd "$(dirname "$0")"
export COMPOSE_PROJECT_NAME=raizes
export RAIZES_VERSION="$(git describe --tags --always 2>/dev/null || echo dev)"
cmd="${1:-}"
case "$cmd" in
  start|restart)
    docker network inspect webnet >/dev/null 2>&1 || docker network create webnet
    "$0" backup || echo "backup failed, continuing" >&2
    docker compose build
    docker compose up -d
    ;;
  stop) docker compose stop ;;
  logs) docker compose logs -f --tail=200 ;;
  backup)
    # The volume is the only copy of the tree: keep 30 daily snapshots.
    dir=/root/backups/raizes; mkdir -p "$dir"
    docker volume inspect raizes_data >/dev/null 2>&1 || { echo "no volume yet"; exit 0; }
    docker run --rm -v raizes_data:/data:ro -v "$dir":/out alpine \
      sh -c "tar czf /out/$(date +%F-%H%M).tar.gz -C /data ."
    ls -1t "$dir"/*.tar.gz | tail -n +31 | xargs -r rm --
    ;;
  user)
    shift; docker compose exec web node dist/server/cli.js user:create "$@" ;;
  *) echo "usage: $0 {start|restart|stop|logs|backup|user} [prod]"; exit 2 ;;
esac
