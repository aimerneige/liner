#!/bin/sh
# Start as root only to fix ownership of the data directory (a bind mount that
# Docker created is owned by root), then run Liner as an unprivileged user.
# PUID/PGID choose that user, e.g. to match the owner of ./liner-data on the host.
set -e
PUID=${PUID:-1000}
PGID=${PGID:-1000}

if [ "$(id -u)" = 0 ]; then
  if [ "$PUID" != "$(id -u liner)" ] || [ "$PGID" != "$(id -g liner)" ]; then
    deluser liner 2>/dev/null || true
    delgroup liner 2>/dev/null || true
    getent group "$PGID" >/dev/null || addgroup -g "$PGID" liner
    adduser -D -H -u "$PUID" -G "$(getent group "$PGID" | cut -d: -f1)" liner
  fi
  case "${LINER_DB_DRIVER:-sqlite}" in
    sqlite | sqlite3)
      dir=$(dirname "${LINER_DB_DSN%%\?*}")
      mkdir -p "$dir"
      # only touch ownership when it is wrong, so large dirs start fast
      if [ "$(stat -c %u:%g "$dir")" != "$PUID:$PGID" ]; then
        chown -R "$PUID:$PGID" "$dir"
      fi
      ;;
  esac
  exec su-exec "$PUID:$PGID" /app/liner "$@"
fi
exec /app/liner "$@"
