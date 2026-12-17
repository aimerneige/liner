#!/bin/sh
# Start as root only to fix ownership of the data directory (a bind mount that
# Docker created is owned by root), then run Liner as an unprivileged user.
# PUID/PGID choose that user, e.g. to match the owner of ./liner-data on the host.
set -e
PUID=${PUID:-1000}
PGID=${PGID:-1000}

own() {
  mkdir -p "$1"
  # only touch ownership when it is wrong, so large dirs start fast
  if [ "$(stat -c %u:%g "$1")" != "$PUID:$PGID" ]; then
    chown -R "$PUID:$PGID" "$1"
  fi
}
own_data() {
  own "${LINER_DATA_DIR:-/data}" # pictures, with every database
  case "${LINER_DB_DRIVER:-sqlite}" in
    sqlite | sqlite3) own "$(dirname "${LINER_DB_DSN%%\?*}")" ;;
  esac
}

# Rootless Docker maps the container's root to the host user that runs Docker;
# there PUID=0 is that user, e.g. the owner of the music files for the tag editor.
if [ "$(id -u)" = 0 ] && [ "$PUID" = 0 ]; then
  own_data
  exec /app/liner "$@"
fi

if [ "$(id -u)" = 0 ]; then
  if [ "$PUID" != "$(id -u liner)" ] || [ "$PGID" != "$(id -g liner)" ]; then
    deluser liner 2>/dev/null || true
    delgroup liner 2>/dev/null || true
    getent group "$PGID" >/dev/null || addgroup -g "$PGID" liner
    adduser -D -H -u "$PUID" -G "$(getent group "$PGID" | cut -d: -f1)" liner
  fi
  own_data
  exec su-exec "$PUID:$PGID" /app/liner "$@"
fi
exec /app/liner "$@"
