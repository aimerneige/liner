#!/usr/bin/env bash
# High-load test suite for a dedicated test machine.
#
#   scripts/loadtest.sh            # defaults below
#   ALBUMS=400 DURATION=90s LEVELS="64 256" scripts/loadtest.sh
#
# 1. generates a tagged test library (3 real-titled + $ALBUMS synthetic albums)
# 2. starts throwaway Navidrome, PostgreSQL and MariaDB containers on
#    127.0.0.1 high ports (removed on exit; library and data stay in dev/)
# 3. go vet + go test -race (repeated)
# 4. for each DB driver and concurrency level: fresh database, Liner server,
#    liner-bench mixed read/write load; results in dev/bench/
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD
ALBUMS=${ALBUMS:-300}
DURATION=${DURATION:-60s}
LEVELS=${LEVELS:-"64 256"}
DRIVERS=${DRIVERS:-"sqlite postgres mysql"}
RACE_COUNT=${RACE_COUNT:-20}
ND_PORT=24533 PG_PORT=25432 MY_PORT=23306 LINER_PORT=28080
PASS=$(head -c 18 /dev/urandom | base64 | tr -dc A-Za-z0-9)
TAG=liner-lt
OUT=$ROOT/dev/bench
mkdir -p "$OUT" dev/navidrome-lt

log() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
cleanup() {
  [ -n "${LINER_PID:-}" ] && kill "$LINER_PID" 2>/dev/null || true
  docker rm -f $TAG-navidrome $TAG-pg $TAG-my >/dev/null 2>&1 || true
}
trap cleanup EXIT

log "machine"
echo "$(nproc) CPUs, $(free -g | awk '/Mem/{print $2}') GB RAM, $(go version | cut -d' ' -f3), node $(node -v)"

log "test library ($ALBUMS synthetic albums)"
python3 scripts/gen-test-library.py dev/music "$ALBUMS" | tail -1
echo "$(find dev/music -name '*.wav' | wc -l) tracks, $(du -sh dev/music | cut -f1)"

log "containers"
cleanup
rm -rf dev/navidrome-lt && mkdir -p dev/navidrome-lt
# rootless Docker already maps container root to us; rootful needs --user
USER_ARG=(--user "$(id -u):$(id -g)")
docker info --format '{{.SecurityOptions}}' | grep -q rootless && USER_ARG=()
docker run -d --name $TAG-navidrome "${USER_ARG[@]}" -p 127.0.0.1:$ND_PORT:4533 \
  -v "$ROOT/dev/music:/music:ro,z" -v "$ROOT/dev/navidrome-lt:/data:z" \
  -e ND_SCANSCHEDULE=0 -e ND_LOGLEVEL=warn deluan/navidrome:latest >/dev/null
docker run -d --name $TAG-pg -p 127.0.0.1:$PG_PORT:5432 -e POSTGRES_USER=liner -e POSTGRES_PASSWORD=liner \
  -e POSTGRES_DB=liner postgres:17-alpine -c max_connections=300 >/dev/null
docker run -d --name $TAG-my -p 127.0.0.1:$MY_PORT:3306 -e MARIADB_USER=liner -e MARIADB_PASSWORD=liner \
  -e MARIADB_DATABASE=liner -e MARIADB_ROOT_PASSWORD=rootpw mariadb:11 --max-connections=500 >/dev/null
for _ in $(seq 1 90); do curl -sf http://127.0.0.1:$ND_PORT/ping >/dev/null && break; sleep 1; done
curl -sf http://127.0.0.1:$ND_PORT/ping >/dev/null || { echo "navidrome did not start:"; docker logs --tail 20 $TAG-navidrome; exit 1; }
curl -sf -X POST http://127.0.0.1:$ND_PORT/auth/createAdmin -H 'Content-Type: application/json' \
  -d "{\"username\":\"admin\",\"password\":\"$PASS\"}" >/dev/null
# wait for the initial scan to index every album
EXPECT=$((ALBUMS + 3))
for _ in $(seq 1 300); do
  N=$(curl -s "http://127.0.0.1:$ND_PORT/rest/getAlbumList2?u=admin&p=$PASS&v=1.16.1&c=lt&f=json&type=newest&size=500" |
    python3 -c 'import json,sys; print(len(json.load(sys.stdin)["subsonic-response"].get("albumList2",{}).get("album",[])))' 2>/dev/null || echo 0)
  [ "$N" -ge "$EXPECT" ] && break
  sleep 2
done
echo "navidrome indexed $N albums"
for _ in $(seq 1 60); do
  docker exec $TAG-pg pg_isready -U liner >/dev/null 2>&1 && docker exec $TAG-my mariadb-admin ping -uliner -pliner --silent >/dev/null 2>&1 && break
  sleep 1
done

log "build"
(cd server && go vet ./... && go build -o liner ./cmd/liner && go build -o liner-bench ./cmd/liner-bench)

log "go test -race -count=$RACE_COUNT"
(cd server && go test -race -count="$RACE_COUNT" ./... 2>&1 | grep -v 'no test files')

dsn() {
  case $1 in
    sqlite) echo "$OUT/bench-$2.db" ;;
    postgres) echo "host=127.0.0.1 port=$PG_PORT user=liner password=liner dbname=liner sslmode=disable" ;;
    mysql) echo "liner:liner@tcp(127.0.0.1:$MY_PORT)/liner" ;;
  esac
}
reset_db() {
  rm -rf "${OUT:?}/data"
  case $1 in
    sqlite) rm -f "$OUT"/bench-*.db* ;;
    postgres) docker exec $TAG-pg psql -qU liner -d liner -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;' >/dev/null ;;
    mysql) docker exec $TAG-my mariadb -uliner -pliner -e 'DROP DATABASE liner; CREATE DATABASE liner;' ;;
  esac
}

STATUS=0
for d in $DRIVERS; do
  for c in $LEVELS; do
    log "load: $d, $c clients, $DURATION"
    reset_db "$d"
    LINER_NAVIDROME_USER=admin LINER_NAVIDROME_PASSWORD="$PASS" LINER_ADMIN_USER=admin LINER_ADMIN_PASSWORD="$PASS" \
      LINER_ADDR=127.0.0.1:$LINER_PORT LINER_NAVIDROME_URL=http://127.0.0.1:$ND_PORT LINER_DB_DRIVER=$d \
      LINER_DB_DSN="$(dsn "$d" "$c")" LINER_DATA_DIR="$OUT/data" LINER_WEB_DIR=/nonexistent LINER_NETEASE=false \
      server/liner >"$OUT/server-$d-$c.log" 2>&1 &
    LINER_PID=$!
    for _ in $(seq 1 100); do curl -sf http://127.0.0.1:$LINER_PORT/api/health >/dev/null && break; sleep 0.1; done
    RSS0=$(ps -o rss= -p $LINER_PID)
    server/liner-bench -url http://127.0.0.1:$LINER_PORT -user admin -pass "$PASS" -c "$c" -d "$DURATION" \
      -label "$d" -json "$OUT/$d-$c.json" || STATUS=1
    echo "server RSS: $((RSS0 / 1024)) MB at start, $(($(ps -o rss= -p $LINER_PID) / 1024)) MB after load"
    kill $LINER_PID && wait $LINER_PID 2>/dev/null || true
    LINER_PID=
    if grep -qiE 'panic|data race|database is locked' "$OUT/server-$d-$c.log"; then
      echo "server log has problems:"; grep -iE 'panic|data race|database is locked' "$OUT/server-$d-$c.log" | sort | uniq -c | head
      STATUS=1
    fi
  done
done

log "done (results in $OUT)"
exit $STATUS
